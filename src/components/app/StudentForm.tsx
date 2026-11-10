import { localIso } from "@/lib/utils";
import { useState } from "react";
import { useStore, type Student } from "@/lib/store";
import { classOf, groupForClass, STUDENT_GROUPS, studentGroupsFor } from "@/lib/groups";
import { Field, inputCls, primaryBtn } from "./Sheet";

export type StudentInput = Omit<Student, "id">;

export const emptyStudent: StudentInput = {
  name: "", age: "", group: STUDENT_GROUPS[0], city: "", startDate: localIso(), guardian: "", phone: "", talebePhone: "", status: "İyi",
};

export function StudentForm({ initial, onSubmit }: { initial: StudentInput; onSubmit: (s: StudentInput) => void }) {
  const { group: activeClass } = useStore();
  const sinif = classOf(initial, activeClass);
  const choices = studentGroupsFor(sinif);
  const [f, setF] = useState(() => ({ ...initial, sinif, group: groupForClass(initial.group, sinif) }));
  const set = (k: keyof StudentInput) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (f.name.trim()) onSubmit({ ...f, sinif, group: groupForClass(f.group, sinif), name: f.name.trim() }); }}>
      <Field label="Adı Soyadı *"><input className={inputCls} value={f.name} onChange={set("name")} autoFocus /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Yaş"><input className={inputCls} inputMode="numeric" value={f.age} onChange={set("age")} /></Field>
        <Field label="Grup">
          <select className={inputCls} value={f.group} onChange={set("group")}>
            {choices.map((label) => <option key={label}>{label}</option>)}
          </select>
        </Field>
        <Field label="Şehir"><input className={inputCls} value={f.city} onChange={set("city")} /></Field>
        <Field label="Başlangıç"><input type="date" className={inputCls} value={f.startDate} onChange={set("startDate")} /></Field>
        <Field label="Veli"><input className={inputCls} value={f.guardian} onChange={set("guardian")} /></Field>
        <Field label="Veli Telefonu"><input type="tel" className={inputCls} value={f.phone} onChange={set("phone")} /></Field>
        <Field label="Talebe Telefonu"><input type="tel" className={inputCls} value={f.talebePhone ?? ""} onChange={set("talebePhone")} /></Field>
      </div>
      <button className={primaryBtn} disabled={!f.name.trim()}>Kaydet</button>
    </form>
  );
}
