"use client";
import { usePathname } from "next/navigation";
import { usePermissions } from "./PermissionsProvider";
import { key, pageMenu } from "@/config/menuAccess";
export default function MenuExport({
  children,
}: {
  children: React.ReactNode;
}) {
  const id = pageMenu(usePathname());
  const { loading, has } = usePermissions();
  return !loading && id && has(key(id, "export")) ? <>{children}</> : null;
}
