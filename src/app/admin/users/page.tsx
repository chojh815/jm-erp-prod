// src/app/admin/users/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import {
  groups,
  actions,
  titles,
  resolveMenus,
  key,
  menuKeys,
} from "@/config/menuAccess";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type UserProfileRow = {
  user_id: string;
  email: string | null;
  name: string | null;
  role: string | null;
  is_active: boolean | null;
};

type OverrideRow = {
  user_id: string;
  perm_key: string;
  allowed: boolean;
  updated_at?: string | null;
};

function cx(...xs: Array<string | false | null | undefined>) {
  return xs.filter(Boolean).join(" ");
}

/**
 * 상태:
 * - "default": 오버라이드 없음 (role 기본값 그대로)
 * - "allow":   allowed=true  (개인 추가 +)
 * - "deny":    allowed=false (개인 차단 -)
 */
type OverrideState = "default" | "allow" | "deny";

export default function AdminUsersPage() {
  const [filter, setFilter] = useState("");
  const [copyId, setCopyId] = useState("");
  const [copiedFrom, setCopiedFrom] = useState("");
  const [loadedId, setLoadedId] = useState("");
  const [failure, setFailure] = useState("");
  const [revision, reload] = useState(0);
  const [q, setQ] = useState("");

  const [users, setUsers] = useState<UserProfileRow[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);

  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const selectedUser = useMemo(
    () => users.find((u) => u.user_id === selectedUserId) || null,
    [users, selectedUserId],
  );

  const [rolePerms, setRolePerms] = useState<Set<string>>(new Set());
  const [overrides, setOverrides] = useState<Map<string, boolean>>(new Map()); // perm_key -> allowed
  const [loadingPerms, setLoadingPerms] = useState(false);

  // UI에서 바로 반영하기 위한 로컬 dirty 상태(perm_key -> state)
  const [localState, setLocalState] = useState<Map<string, OverrideState>>(
    new Map(),
  );
  const [saving, setSaving] = useState(false);
  const [statusSaving, setStatusSaving] = useState(false);

  const filteredUsers = useMemo(() => {
    const qq = q.trim().toLowerCase();
    if (!qq) return users;
    return users.filter((u) => {
      const hay =
        `${u.email ?? ""} ${u.name ?? ""} ${u.role ?? ""}`.toLowerCase();
      return hay.includes(qq);
    });
  }, [users, q]);

  // 1) 유저 목록 로드
  useEffect(() => {
    let mounted = true;

    (async () => {
      try {
        setLoadingUsers(true);

        // ✅ user_profiles는 supabaseAdmin으로 관리할 거라, 서버 API가 있으면 그걸 쓰는게 정석.
        // 지금은 간단히 "admin API 하나 더 만들지 않고" roles/permissions 작업 계속하려고,
        // 이미 존재할 가능성이 큰 /api/admin/users/list 가 없을 수 있으니,
        // 아래는 "임시"로 /api/admin/users/list 를 기대하지 않고,
        // user_profiles가 공개되지 않았으면 실패할 수 있음.
        //
        // ✅ 안전하게 가려면 다음 턴에 /api/admin/users/list 도 만들어주면 된다.
        //
        const res = await fetch("/api/admin/users/list", {
          cache: "no-store",
          credentials: "include",
        });
        if (!res.ok) {
          // 최소 안내용
          if (!mounted) return;
          setUsers([]);
          setSelectedUserId("");
          setLoadingUsers(false);
          return;
        }

        const json = await res.json();
        if (!mounted) return;

        const rows = (json?.users ?? json?.data ?? []) as UserProfileRow[];
        setUsers(Array.isArray(rows) ? rows : []);
        setSelectedUserId(
          Array.isArray(rows) && rows.length ? rows[0].user_id : "",
        );
        setLoadingUsers(false);
      } catch {
        if (!mounted) return;
        setUsers([]);
        setSelectedUserId("");
        setLoadingUsers(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  // 2) 선택 유저 바뀌면: role 기본 perms + 개인 overrides 로드
  useEffect(() => {
    if (!selectedUserId || !selectedUser?.role) return;

    let mounted = true;

    (async () => {
      try {
        setLoadingPerms(true);
        setLoadedId("");
        setFailure("");
        setCopyId("");
        setCopiedFrom("");
        setLocalState(new Map()); // 유저 바뀌면 dirty 초기화

        const pRes = await fetch(
          `/api/admin/users/${encodeURIComponent(selectedUserId)}/permissions`,
          { cache: "no-store", credentials: "include" },
        );
        const pJson = await pRes.json();
        if (!pRes.ok || !Array.isArray(pJson.base_permissions))
          throw Error("load");

        const base: string[] = Array.isArray(pJson?.base_permissions)
          ? pJson.base_permissions
          : [];
        const roleSet = new Set(base.map(String));
        const ov: OverrideRow[] = Array.isArray(pJson?.overrides)
          ? pJson.overrides
          : [];
        const map = new Map<string, boolean>();
        for (const r of ov) map.set(String(r.perm_key), Boolean(r.allowed));

        if (!mounted) return;
        setLoadedId(selectedUserId);
        setRolePerms(roleSet);
        setOverrides(map);

        setLoadingPerms(false);
      } catch {
        if (!mounted) return;
        setFailure("권한 조회 실패 · 다시 시도해 주세요.");
        setRolePerms(new Set());
        setOverrides(new Map());
        setLoadingPerms(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, [selectedUserId, selectedUser?.role, revision]);

  const isAdmin = selectedUser?.role?.trim().toLowerCase() === "admin";
  const locked =
    saving ||
    loadingPerms ||
    !selectedUser ||
    isAdmin ||
    selectedUser.is_active === false ||
    loadedId !== selectedUserId;
  const pending = new Map(overrides);
  for (const [code, value] of localState) {
    if (value === "default") pending.delete(code);
    else pending.set(code, value === "allow");
  }
  const effective = isAdmin ? menuKeys : resolveMenus(rolePerms, pending);
  const prior = isAdmin ? menuKeys : resolveMenus(rolePerms, overrides);
  const changed = [...menuKeys].filter(
    (k) => effective.has(k) !== prior.has(k),
  );
  function stage(codes: string[], value: OverrideState) {
    if (locked) return;
    const next = new Map(localState);
    for (const code of codes) {
      const existing = !overrides.has(code)
        ? "default"
        : overrides.get(code)
          ? "allow"
          : "deny";
      if (existing === value) next.delete(code);
      else next.set(code, value);
    }
    setLocalState(next);
  }
  async function copyAccess() {
    if (locked || !copyId || copyId === selectedUserId) return;
    if (
      localState.size &&
      !confirm("저장 전 변경을 복사한 권한으로 대체할까요?")
    )
      return;
    setSaving(true);
    try {
      const r = await fetch(
        "/api/admin/users/" + encodeURIComponent(copyId) + "/permissions",
        { cache: "no-store" },
      );
      const data = await r.json();
      if (
        !r.ok ||
        data.user?.user_id !== copyId || data.user?.is_active === false ||
        !Array.isArray(data.effective_permissions)
      )
        throw Error("원본 권한을 불러올 수 없습니다.");
      const source = new Set(data.effective_permissions);
      const next = new Map<string, OverrideState>();
      for (const code of menuKeys)
        if (code !== key("admin") && overrides.get(code) !== source.has(code))
          next.set(code, source.has(code) ? "allow" : "deny");
      setCopiedFrom(data.user.email || data.user.name || "선택한 사용자");
      setLocalState(next);
      setFilter("");
    } catch (e: any) {
      alert(e.message);
    } finally {
      setSaving(false);
    }
  }
  async function saveChanges() {
    if (locked || !localState.size) return;
    if (
      !confirm(
        (selectedUser?.email || selectedUserId) +
          " · 권한 " +
          localState.size +
          "개 변경을 저장할까요? 역할은 유지됩니다.",
      )
    )
      return;
    setSaving(true);
    try {
      const res = await fetch("/api/admin/users/permission-overrides", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: selectedUserId,
          changes: Object.fromEntries(localState),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw Error(data.error || "권한 저장 실패");
      setLoadedId("");
      reload((n) => n + 1);
      alert("권한을 저장했습니다.");
    } catch (e: any) {
      alert(e.message);
    } finally {
      setSaving(false);
    }
  }
  async function changeSelectedUserStatus(nextActive: boolean) {
    if (!selectedUserId || !selectedUser) return;

    const action = nextActive ? "reactivate" : "deactivate";
    const message = nextActive
      ? `Reactivate ${selectedUser.email || "this user"}?\n\nPrevious role and permission overrides will be kept.`
      : `Deactivate ${selectedUser.email || "this user"}?\n\nERP access will be blocked, but role and permission overrides will be kept for possible reactivation.`;

    if (!window.confirm(message)) return;

    try {
      setStatusSaving(true);
      const res = await fetch(
        `/api/admin/users/${encodeURIComponent(selectedUserId)}/status`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ is_active: nextActive }),
        },
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        alert(json?.error || `Failed to ${action} user.`);
        return;
      }

      setUsers((prev) =>
        prev.map((u) =>
          u.user_id === selectedUserId
            ? { ...u, is_active: json?.user?.is_active ?? nextActive }
            : u,
        ),
      );
      setLocalState(new Map());
      alert(nextActive ? "User reactivated." : "User deactivated.");
    } catch (e: any) {
      alert(e?.message || `Failed to ${action} user.`);
    } finally {
      setStatusSaving(false);
    }
  }

  const term = filter.trim().toLowerCase();
  return (
    <div className="p-6 space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-2xl font-semibold">ERP Users</div>
          <div className="text-sm text-slate-500">
            사용자를 선택해 메뉴별 권한을 설정하거나 다른 사용자의 권한을 복사하세요.
          </div>
        </div>
      </div>

      <div className="grid grid-cols-12 gap-4">
        {/* Users list */}
        <div className="col-span-4 border rounded-lg bg-white">
          <div className="p-3 border-b">
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="사용자 검색"
            />
          </div>

          <div className="max-h-[70vh] overflow-auto p-2 space-y-1">
            {loadingUsers ? (
              <div className="p-3 text-sm text-slate-500">Loading users...</div>
            ) : filteredUsers.length === 0 ? (
              <div className="p-3 text-sm text-slate-500">
                No users. (If this is empty, create /api/admin/users/list next.)
              </div>
            ) : (
              filteredUsers.map((u) => {
                const active = u.user_id === selectedUserId;
                return (
                  <button
                    key={u.user_id}
                    className={cx(
                      "w-full text-left rounded-md px-3 py-2 border transition",
                      active
                        ? "bg-slate-900 text-white"
                        : "bg-white hover:bg-slate-50",
                    )}
                    disabled={saving || statusSaving}
                    onClick={() => {
                      if (
                        !active &&
                        (!localState.size ||
                          confirm("저장하지 않은 권한 변경을 취소할까요?"))
                      )
                        setSelectedUserId(u.user_id);
                    }}
                  >
                    <div className="text-sm font-medium">
                      {u.email || "(no email)"}
                    </div>
                    <div
                      className={cx(
                        "text-xs",
                        active ? "text-white/80" : "text-slate-500",
                      )}
                    >
                      {u.name || "-"} · role: {u.role || "viewer"} ·{" "}
                      {u.is_active === false ? "inactive" : "active"}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Overrides */}
        <div className="col-span-8 min-w-0 border rounded-lg bg-white">
          <div className="p-4 border-b flex items-center justify-between">
            <div>
              <div className="text-lg font-semibold">Permission Overrides</div>
              <div className="text-sm text-slate-500">
                User:{" "}
                <span className="font-medium">
                  {selectedUser?.email || "-"}
                </span>{" "}
                · role:{" "}
                <span className="font-medium">
                  {selectedUser?.role || "viewer"}
                </span>{" "}
                · status:{" "}
                <span
                  className={cx(
                    "font-medium",
                    selectedUser?.is_active === false
                      ? "text-red-600"
                      : "text-green-700",
                  )}
                >
                  {selectedUser?.is_active === false ? "inactive" : "active"}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {selectedUser?.is_active === false ? (
                <Button
                  onClick={() => changeSelectedUserStatus(true)}
                  disabled={!selectedUserId || statusSaving || saving}
                  className="bg-green-600 hover:bg-green-700"
                >
                  {statusSaving ? "Saving..." : "Reactivate User"}
                </Button>
              ) : (
                <Button
                  onClick={() => changeSelectedUserStatus(false)}
                  disabled={!selectedUserId || statusSaving || saving}
                  variant="destructive"
                >
                  {statusSaving ? "Saving..." : "Deactivate User"}
                </Button>
              )}
              <Button
                onClick={saveChanges}
                disabled={locked || statusSaving || localState.size === 0}
              >
                {saving ? "Saving..." : `Save (${localState.size})`}
              </Button>
            </div>
          </div>

          <div className="p-4">
            <div className="space-y-3 text-sm">
              <p>
                개인별 허용·차단이 역할보다 우선합니다. 기본을 선택하면 기존 개인 설정과 역할 권한을 따릅니다. ERP Users와
                사용자·역할 관리는 Admin 전용입니다. 메뉴 조회를 차단하면 해당
                메뉴의 다른 작업도 차단됩니다.
              </p>
              {isAdmin && (
                <p>
                  Admin은 항상 전체 권한입니다. 다른 사용자를 선택해 권한을
                  설정하세요.
                </p>
              )}
              {selectedUser?.is_active === false && (
                <p>비활성 상태 · 기존 설정은 유지됩니다.</p>
              )}
              {failure && (
                <button
                  className="text-red-700"
                  onClick={() => reload((n) => n + 1)}
                >
                  {failure}
                </button>
              )}
              {!isAdmin && (
                <div className="flex flex-wrap gap-2 items-center rounded-lg bg-slate-50 p-3">
                  <select
                    aria-label="권한을 가져올 사용자"
                    className="border p-2 rounded"
                    disabled={locked}
                    value={copyId}
                    onChange={(e) => setCopyId(e.target.value)}
                  >
                    <option value="">권한을 가져올 사용자 선택</option>
                    {users
                      .filter(
                        (u) =>
                          u.user_id !== selectedUserId && u.is_active !== false,
                      )
                      .map((u) => (
                        <option key={u.user_id} value={u.user_id}>
                          {u.email} ({u.role})
                        </option>
                      ))}
                  </select>
                  <Button disabled={locked || !copyId} onClick={copyAccess}>
                    권한 복사 미리보기
                  </Button>
                  <p className="w-full text-xs">
                    선택한 원본 사용자의 현재 허용·차단 상태를 {selectedUser?.email}에 복사합니다.
                    Save를 눌러야 적용되며 역할과 관리자 자격은 유지됩니다. 이후 원본의 변경은 따라가지 않습니다.
                  </p>
                </div>
              )}
              <Input
                placeholder="메뉴 검색 · Finance, Cashbook, 원가 등"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              {!!(localState.size || copiedFrom) && (
                <div className="sticky top-16 z-10 flex flex-wrap items-center gap-2 border bg-amber-50 p-2">
                  <span>
                    {copiedFrom && copiedFrom + " → "}
                    {selectedUser?.email} · 실제 변경 {changed.length}개 · 설정
                    변경 {localState.size}개
                  </span>
                  <Button
                    disabled={locked || !localState.size}
                    onClick={saveChanges}
                  >
                    Save
                  </Button>
                  <Button
                    variant="outline"
                    disabled={locked}
                    onClick={() => {
                      setLocalState(new Map());
                      setCopiedFrom("");
                    }}
                  >
                    취소
                  </Button>
                </div>
              )}
              {loadingPerms ? (
                <p>권한 불러오는 중…</p>
              ) : (
                loadedId === selectedUserId &&
                groups.map((g) => {
                  const items = g.items.filter(
                    (m) =>
                      m.id !== "admin" &&
                      [
                        g.label,
                        m.label,
                        m.href,
                        ...m.inherited,
                        ["costings", "quotes"].includes(m.id)
                          ? "원가 견적"
                          : m.id === "margin"
                            ? "마진"
                            : "",
                      ]
                        .join(" ")
                        .toLowerCase()
                        .includes(term),
                  );
                  if (!items.length) return null;
                  const codes = items.flatMap((m) =>
                    m.fields.map((f) => f.code),
                  );
                  return (
                    <section
                      key={g.label}
                      className="rounded-lg border overflow-auto"
                    >
                      <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-slate-100">
                        <strong className="mr-auto">{g.label}</strong>
                        {(["allow", "deny", "default"] as const).map((v, i) => (
                          <button
                            type="button"
                            className="border bg-white rounded px-2 py-1 disabled:opacity-50"
                            key={v}
                            disabled={locked}
                            onClick={() => stage(codes, v)}
                          >
                            {term ? "검색 결과 " : "전체 "}
                            {["허용", "차단", "기본"][i]}
                          </button>
                        ))}
                      </div>
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr>
                            <th className="p-2">메뉴</th>
                            {actions.map((a) => (
                              <th className="p-2" key={a}>
                                {titles[a]}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {items.map((m) => (
                            <tr className="border-t" key={m.id}>
                              <th className="p-2">{m.label}</th>
                              {actions.map((a) => {
                                const f = m.fields.find(
                                  (field) => field.action === a,
                                );
                                if (!f)
                                  return (
                                    <td className="p-2 text-slate-400" key={a}>
                                      —
                                    </td>
                                  );
                                const k = f.code,
                                  ok = effective.has(k);
                                return (
                                  <td
                                    key={k}
                                    className={cx(
                                      "p-1",
                                      localState.has(k) && "bg-amber-50",
                                    )}
                                  >
                                    <select
                                      aria-label={m.label + " " + titles[a]}
                                      disabled={locked}
                                      className="w-full min-w-[80px] rounded border p-1"
                                      value={
                                        !pending.has(k)
                                          ? "default"
                                          : pending.get(k)
                                            ? "allow"
                                            : "deny"
                                      }
                                      onChange={(e) =>
                                        stage(
                                          [k],
                                          e.target.value as OverrideState,
                                        )
                                      }
                                    >
                                      <option value="default">
                                        기본 {rolePerms.has(k) ? "ON" : "OFF"}
                                      </option>
                                      <option value="allow">허용</option>
                                      <option value="deny">차단</option>
                                    </select>
                                    <div
                                      className={
                                        ok ? "text-green-700" : "text-slate-500"
                                      }
                                    >
                                      {prior.has(k) !== ok &&
                                        (ok ? "차단 → " : "허용 → ")}
                                      {ok ? "허용" : "차단"}
                                    </div>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </section>
                  );
                })
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
