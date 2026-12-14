"use client";

import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { COURIER_CARRIERS } from "@/lib/courierCarrier";

const NO_CARRIER = "__no_carrier__";
const OTHER_CARRIER = "__other_carrier__";

export function CourierCarrierSelect({ value, onChange, disabled }: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const [editingOther, setEditingOther] = useState(false);
  const isListed = COURIER_CARRIERS.some((carrier) => carrier === value);
  const showOther = editingOther || (value !== "" && !isListed);

  return (
    <div className="space-y-1">
      <Select
        value={showOther ? OTHER_CARRIER : value}
        disabled={disabled}
        onValueChange={(selection) => {
          setEditingOther(selection === OTHER_CARRIER);
          onChange(selection === NO_CARRIER || selection === OTHER_CARRIER ? "" : selection);
        }}
      >
        <SelectTrigger aria-label="Courier carrier">
          <SelectValue placeholder="Select carrier" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_CARRIER}>Not selected</SelectItem>
          {COURIER_CARRIERS.map((carrier) => (
            <SelectItem key={carrier} value={carrier}>{carrier}</SelectItem>
          ))}
          <SelectItem value={OTHER_CARRIER}>Other</SelectItem>
        </SelectContent>
      </Select>
      {showOther && (
        <Input
          aria-label="Other courier carrier"
          placeholder="Carrier name"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onBlur={() => { if (!value.trim()) setEditingOther(false); }}
          disabled={disabled}
        />
      )}
    </div>
  );
}
