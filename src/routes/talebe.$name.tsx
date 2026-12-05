import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import {
  ArrowLeft, Pencil, Trash2, MapPin, User, Phone, Plus,
  CalendarDays, Clock, CalendarOff, Sunrise, Sun, CloudSun, Sunset, Moon,
  CheckCircle2, CalendarX, AlertTriangle, PenLine, ThumbsUp, Camera,
} from "@/components/app/icons";
import { Avatar } from "@/components/app/AppShell";
import { Sheet } from "@/components/app/Sheet";
import { StudentForm } from "@/components/app/StudentForm";
import { TutanakForm } from "@/components/app/TutanakForm";
import { TutanakFiles } from "@/components/app/TutanakFiles";
import { deleteFile, newFileId, prepareFile, putFile } from "@/lib/attachments";
import { useStore, type Student, type Tutanak } from "@/lib/store";
import { PdfButton } from "@/components/app/PdfButton";
import { takrirStats } from "@/lib/takrir";
import { computeStats, daysSinceFirst, monthly, VAKITLER } from "@/lib/stats";
import { telHref } from "@/lib/phone";
import { studentPhotoUrl, uploadStudentPhoto } from "@/lib/student-photo";
import { StudentPhotoViewer } from "@/components/app/StudentPhotoViewer";
import { Button } from "@/components/ui/button";
import { missedPrayerDetails } from "@/lib/stats";

export const Route = createFileRoute("/talebe/$name")({
  head: () => ({
    meta: [
      { title: "Talebe Detayı — Kur'an Kursu" },
      { name: "description", content: "Talebe detayı: yoklama özeti, tutanaklar ve aile raporu." },
      { property: "og:title", content: "Talebe Detayı — Kur'an Kursu" },
      { property: "og:description", content: "Talebe detayı: yoklama özeti, tutanaklar ve aile raporu." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: TalebeDetay,
});

const tabs = ["Yoklama", "Tutanaklar", "Aile Raporu"] as const;
const vakitIcons = { Sabah: Sunrise, Öğle: Sun, İkindi: CloudSun, Akşam: Sunset, Yatsı: Moon } as Record<string, typeof Clock>;

/** A phone number that opens the dialer with one tap. */
function PhoneLink({ label, value }: { label: string; value: string }) {
  const href = telHref(value);
  if (!href) return <span className="flex items-center gap-1.5"><Phone className="h-4 w-4" /> {label}: {value}</span>;
  return (
    <a
      href={href}
      title={`${label} numarasını ara: ${value}`}
      className="-mx-1.5 flex items-center gap-1.5 rounded-xl px-1.5 py-1 font-medium text-primary active:bg-brand-soft"
    >
      <Phone className="h-4 w-4" /> {label}: {value}
    </a>
  );
}
function TutCard({ t, student, onSign, onRemove, onUploadSigned }: { t: Tutanak; student: Student; onSign?: () => void; onRemove?: () => void; onUploadSigned?: (f: File) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const btn = "flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium";
  return (
    <div className="border-b border-border py-4">
      <div className="flex items-start gap-3">
        <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${t.positive ? "bg-brand-soft" : "bg-amber-soft"}`}>
          {t.positive ? <ThumbsUp className="h-5 w-5 text-good" /> : <AlertTriangle className="h-5 w-5 text-warn" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{t.title}</p>
          <p className="text-xs text-muted-foreground">{t.date}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <span className={`rounded-full px-3 py-1 text-xs ${t.positive ? "bg-good text-primary-foreground" : "bg-destructive text-destructive-foreground"}`}>{t.tag}</span>
          <span className={`flex items-center gap-1 text-xs ${t.docId ? "text-good" : "text-muted-foreground"}`}><PenLine className="h-3.5 w-3.5" /> {t.docId ? "İmzalı" : "İmza bekliyor"}</span>
        </div>
      </div>
      {t.docId ? (
        <TutanakFiles docId={t.docId} />
      ) : (
        <>
          {t.body && <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed">{t.body}</p>}
          <TutanakFiles photoId={t.photoId} />
        </>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {t.docId ? (
          <PdfButton
            make={() => import("@/lib/student-pdf").then((m) => m.makeSignedTutanakPdf(student, t))}
            depsKey={JSON.stringify([t, student])}
            label="Aileye Gönder (PDF)"
            readyLabel="PDF hazır — Gönder"
            className={`${btn} bg-primary text-primary-foreground`}
          />
        ) : (
          <PdfButton
            make={() => import("@/lib/student-pdf").then((m) => m.makeTutanakPdf(student, t, null, "print"))}
            depsKey={JSON.stringify([t, student, "print"])}
            label="Yazdır (imza için)"
            className={`${btn} bg-primary text-primary-foreground`}
          />
        )}
        {onUploadSigned && (
          <>
            <button type="button" onClick={() => fileRef.current?.click()} className={`${btn} border border-border bg-card`}>
              <Camera className="h-4 w-4" /> {t.docId ? "Fotoğrafı değiştir" : "İmzalı fotoğrafı yükle"}
            </button>
            <input ref={fileRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onUploadSigned(f); e.target.value = ""; }} />
          </>
        )}
      </div>
      {onRemove && <div className="mt-3 text-right"><button onClick={onRemove} className="inline-flex items-center gap-1 text-xs text-destructive"><Trash2 className="h-3.5 w-3.5" /> Sil</button></div>}
    </div>
  );
}

function TalebeDetay() {
  const { name: raw } = Route.useParams();
  const store = useStore();
  const navigate = useNavigate();
  const [tab, setTab] = useState<(typeof tabs)[number]>("Yoklama");
  const [sheet, setSheet] = useState<null | "edit" | "tutanak" | "missed-prayers">(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [confirmPhotoRemoval, setConfirmPhotoRemoval] = useState(false);
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const found = store.students.find((s) => s.id === raw) ?? store.students.find((s) => s.name === decodeURIComponent(raw));
  const student = found;
  const id = found?.id ?? raw;

  if (!student) {
    return (
      <>
        <Link to="/" className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><ArrowLeft className="h-4 w-4" /> Talebeler</Link>
        <p className="mt-10 text-center text-muted-foreground">Talebe bulunamadı.</p>
      </>
    );
  }

  const rows = store.attendance.filter((a) => a.studentId === id).sort((a, b) => b.date.localeCompare(a.date));
  const tut = store.tutanaklar.filter((t) => t.studentId === id).sort((a, b) => b.date.localeCompare(a.date));
  const st = computeStats(rows);
  const months = monthly(rows);
  const tk = takrirStats(store.takrirler, id);

  const remove = () => {
    if (confirm(`${student.name} ve tüm kayıtları silinsin mi?`)) { tut.forEach((t) => { if (t.photoId) deleteFile(t.photoId); if (t.docId) deleteFile(t.docId); }); store.removeStudent(id); navigate({ to: "/" }); }
  };

  const uploadSigned = async (t: Tutanak, file: File) => {
    try {
      const id = newFileId();
      await putFile(id, await prepareFile(file));
      if (t.docId) void deleteFile(t.docId);
      store.updateTutanak(t.id, { docId: id, signed: true });
    } catch {
      alert("Fotoğraf kaydedilemedi. Telefonda yer kalmamış olabilir.");
    }
  };
  const removeTut = (t: Tutanak) => {
    if (!confirm("Tutanak silinsin mi?")) return;
    store.removeTutanak(t.id);
    if (t.photoId) deleteFile(t.photoId);
    if (t.docId) deleteFile(t.docId);
  };

  const uploadPhoto = async (file: File) => {
    setPhotoError(null);
    setPhotoUploading(true);
    try {
      const photo = await uploadStudentPhoto(file);
      store.updateStudent(id, { photo });
    } catch (error) {
      console.warn("Fotoğraf yüklenemedi", error);
      setPhotoError(error instanceof Error && error.message === "Fotoğraf çok büyük" ? error.message : "Fotoğraf yüklenemedi");
    } finally {
      setPhotoUploading(false);
    }
  };

  const pos = tut.filter((t) => t.positive);
  const neg = tut.filter((t) => !t.positive);

  return (
    <>
      <Link to="/" className="mt-4 flex items-center gap-2 text-sm text-muted-foreground print:hidden">
        <ArrowLeft className="h-4 w-4" /> Talebeler
      </Link>

      <div className="mt-3 rounded-2xl border border-border bg-card p-4 print:hidden">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <input
              ref={photoInput}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void uploadPhoto(file);
              }}
            />
            <button
              type="button"
              onClick={() => { if (student.photo) setPhotoViewerOpen(true); else photoInput.current?.click(); }}
              disabled={photoUploading}
              className="block h-11 w-11 overflow-hidden rounded-full disabled:opacity-70"
              aria-label={student.photo ? "Fotoğrafı aç" : "Fotoğraf ekle"}
              title={student.photo ? "Fotoğrafı aç" : "Fotoğraf ekle"}
            >
              {student.photo ? (
                <img src={studentPhotoUrl(student.photo.storageName)} alt={`${student.name} fotoğrafı`} className="h-11 w-11 rounded-full object-cover" />
              ) : (
                <Avatar name={student.name} />
              )}
            </button>
            <h2 className="mt-2 break-words font-serif text-2xl font-bold leading-tight">{student.name}</h2>
            <p className="text-sm text-muted-foreground">
              {[student.age && `${student.age} yaş`, student.group].filter(Boolean).join(" · ")}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
              <button type="button" onClick={() => photoInput.current?.click()} disabled={photoUploading} className="text-primary disabled:opacity-70">
                {photoUploading ? "Yükleniyor…" : student.photo ? "Fotoğrafı değiştir" : "Fotoğraf ekle"}
              </button>
              {student.photo && !photoUploading && (
                confirmPhotoRemoval ? (
                  <>
                    <button type="button" onClick={() => { setPhotoError(null); store.updateStudent(id, { photo: undefined }); setConfirmPhotoRemoval(false); }} className="text-destructive">Evet, kaldır</button>
                    <button type="button" onClick={() => setConfirmPhotoRemoval(false)} className="text-muted-foreground">Vazgeç</button>
                  </>
                ) : (
                  <button type="button" onClick={() => setConfirmPhotoRemoval(true)} className="text-destructive">Fotoğrafı kaldır</button>
                )
              )}
              {photoError && <span className="text-destructive">{photoError}</span>}
            </div>
          </div>
          <button onClick={() => setSheet("edit")} className="shrink-0 rounded-xl border border-border p-2" aria-label="Düzenle"><Pencil className="h-4 w-4" /></button>
          <button onClick={remove} className="shrink-0 rounded-xl p-2 text-destructive" aria-label="Sil"><Trash2 className="h-4 w-4" /></button>
        </div>
        {(student.guardian || student.phone || student.talebePhone || student.city) && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-3 text-sm text-muted-foreground">
            {student.guardian && <span className="flex items-center gap-1.5"><User className="h-4 w-4" /> {student.guardian}</span>}
            {student.talebePhone && <PhoneLink label="Talebe" value={student.talebePhone} />}
            {student.phone && <PhoneLink label="Veli" value={student.phone} />}
            {student.city && <span className="flex items-center gap-1.5"><MapPin className="h-4 w-4" /> {student.city}</span>}
          </div>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3 gap-1 rounded-2xl bg-surface p-1.5 print:hidden">
        {tabs.map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`rounded-xl py-2 text-sm ${tab === t ? "bg-card font-semibold shadow-sm" : "text-muted-foreground"}`}>{t}</button>
        ))}
      </div>

      {tab === "Yoklama" && (
        <>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center sm:grid-cols-4">
            {[
              { l: "Toplam Gün", v: st.toplam, c: "text-foreground" },
              { l: "Kılınan Namaz", v: st.namazKilinan, c: "text-good" },
              { l: "Katılmadığı Namaz", v: st.namazKacirilan, c: "text-destructive" },
              { l: "Derse Katıldı (gün)", v: st.ders, c: "text-primary" },
              { l: "Derse Katılmadı (gün)", v: st.dersKatilmadi, c: "text-destructive" },
              { l: "Geç Kaldı (vakit)", v: st.gecVakit, c: "text-warn" },
              { l: "İzinli (vakit)", v: st.izinliVakit, c: "text-info" },
              { l: "Hasta (vakit)", v: st.hastaVakit, c: "text-info" },
              { l: "Takrir Verdi (gün)", v: tk.verdi, c: "text-good" },
              { l: "Takrir Vermedi (gün)", v: tk.vermedi, c: "text-destructive" },
            ].map((s) => (
              <div key={s.l} className="rounded-2xl bg-surface py-3">
                {s.l === "Katılmadığı Namaz" ? (
                  <Button variant="ghost" disabled={s.v === 0} onClick={() => setSheet("missed-prayers")} className="block h-auto w-full whitespace-normal rounded-none p-0 text-center font-normal hover:bg-transparent disabled:opacity-100">
                    <span className={`block font-serif text-2xl font-bold ${s.c}`}>{s.v}</span>
                    <span className="block text-xs text-muted-foreground">{s.l}</span>
                  </Button>
                ) : <>
                  <p className={`font-serif text-2xl font-bold ${s.c}`}>{s.v}</p>
                  <p className="text-xs text-muted-foreground">{s.l}</p>
                </>}
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between rounded-2xl bg-surface px-3 py-3">
            {VAKITLER.map((v) => {
              const Icon = vakitIcons[v] ?? Clock;
              return (
                <div key={v} className="flex flex-1 flex-col items-center">
                  <Icon className="h-4 w-4 text-good" />
                  <p className="mt-1 font-serif text-lg font-bold">{st.vakit[v] ? st.vakit[v] : "\u00a0"}</p>
                  <p className="text-[11px] text-muted-foreground">{v}</p>
                </div>
              );
            })}
          </div>

          {months.length > 0 && (
            <div className="mt-4 rounded-2xl border border-border bg-card p-4">
              <h4 className="font-serif text-lg font-bold">Aylık Gelişim</h4>
              <div className="mt-3 flex h-28 items-end gap-4 border-b border-border px-2">
                {months.map((m) => (
                  <div key={m.key} className="flex h-full flex-1 items-end justify-center gap-1.5">
                    <div className="w-5 rounded-t-lg bg-good" style={{ height: `${Math.max(m.namaz, 2)}%` }} title={`Namaz %${m.namaz}`} />
                    <div className="w-5 rounded-t-lg bg-warn" style={{ height: `${Math.max(m.ders, 2)}%` }} title={`Ders %${m.ders}`} />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex gap-4 px-2 text-xs text-muted-foreground">{months.map((m) => <span key={m.key} className="flex-1 text-center">{m.ay}</span>)}</div>
              <div className="mt-2 flex justify-center gap-6 text-xs text-muted-foreground">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-good" /> Namaz %</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-warn" /> Ders %</span>
              </div>
            </div>
          )}
        </>
      )}

      {tab === "Tutanaklar" && (
        <>
          <div className="mt-6 flex items-start justify-between gap-3">
            <h3 className="font-serif text-2xl font-bold leading-tight">Tutanaklar & Davranış Kayıtları</h3>
            <button onClick={() => setSheet("tutanak")} className="flex shrink-0 items-center gap-2 rounded-xl bg-destructive px-4 py-2.5 text-sm text-destructive-foreground"><Plus className="h-4 w-4" /> Tutanak Ekle</button>
          </div>
          <h4 className="mt-5 font-serif text-lg font-bold text-primary">Olumlu ({pos.length})</h4>
          <div className="mt-3 space-y-4">{pos.length ? pos.map((t) => <TutCard key={t.id} t={t} student={student} onSign={() => store.updateTutanak(t.id, { signed: !t.signed })} onRemove={() => removeTut(t)} onUploadSigned={(f) => uploadSigned(t, f)} />) : <p className="text-sm text-muted-foreground">Kayıt yok.</p>}</div>
          <h4 className="mt-5 font-serif text-lg font-bold text-warn">Olumsuz ({neg.length})</h4>
          <div className="mt-3 space-y-4">{neg.length ? neg.map((t) => <TutCard key={t.id} t={t} student={student} onSign={() => store.updateTutanak(t.id, { signed: !t.signed })} onRemove={() => removeTut(t)} onUploadSigned={(f) => uploadSigned(t, f)} />) : <p className="text-sm text-muted-foreground">Kayıt yok.</p>}</div>
        </>
      )}

      {tab === "Aile Raporu" && (
        <>
          <div className="mt-6 flex items-center justify-between print:hidden">
            <h3 className="font-serif text-2xl font-bold">Aile Raporu</h3>
            <PdfButton
              auto
              make={() => import("@/lib/student-pdf").then((m) => m.makeStudentPdf(student, rows, tut))}
              depsKey={JSON.stringify([student, rows, tut])}
              label="PDF İndir"
              className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-70"
            />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">PDF; yoklama özeti, tüm tutanaklar, fotoğraflar ve imzalı belgeleri içerir.</p>
          <div className="mt-4 rounded-2xl border border-border bg-card p-5">
            <div className="flex items-center gap-4">
              <Avatar name={student.name} />
              <div>
                <p className="font-serif text-xl font-bold">{student.name}</p>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  {student.age && <span>{student.age} yaş</span>}
                  {student.group && <span className="rounded-full bg-amber-soft px-2.5 py-0.5 text-xs font-medium text-warn">{student.group}</span>}
                  {student.city && <span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" /> {student.city}</span>}
                </div>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-3 gap-y-6 border-t border-border pt-5 text-center">
              {[
                { icon: CheckCircle2, v: st.namazKilinan, l: "Cemaatle Kılınan Namaz", c: "text-good" },
                { icon: CalendarX, v: st.namazKacirilan, l: "Katılmadığı Namaz", c: "text-destructive" },
                { icon: CalendarDays, v: st.toplam, l: "Toplam Gün", c: "text-muted-foreground" },
                { icon: CheckCircle2, v: st.ders, l: "Derse Katıldığı Gün", c: "text-good" },
                { icon: CalendarX, v: st.dersKatilmadi, l: "Derse Katılmadığı Gün", c: "text-destructive" },
                { icon: Clock, v: st.gecVakit, l: "Geç Kaldığı Vakit", c: "text-warn" },
                { icon: CalendarOff, v: st.izinliVakit, l: "İzinli Vakit", c: "text-info" },
                { icon: CalendarOff, v: st.hastaVakit, l: "Hasta Vakit", c: "text-info" },
              ].map((s) => (
                <div key={s.l}>
                  {s.l === "Katılmadığı Namaz" ? (
                    <Button variant="ghost" disabled={s.v === 0} onClick={() => setSheet("missed-prayers")} className="block h-auto w-full whitespace-normal rounded-none p-0 text-center font-normal hover:bg-transparent disabled:opacity-100 [&_svg]:size-7">
                      <s.icon className={`mx-auto h-7 w-7 ${s.c}`} />
                      <span className="mt-1 block font-serif text-2xl font-bold">{s.v}</span>
                      <span className="block text-xs text-muted-foreground">{s.l}</span>
                    </Button>
                  ) : <>
                    <s.icon className={`mx-auto h-7 w-7 ${s.c}`} />
                    <p className="mt-1 font-serif text-2xl font-bold">{s.v}</p>
                    <p className="text-xs text-muted-foreground">{s.l}</p>
                  </>}
                </div>
              ))}
            </div>
          </div>
          <h4 className="mt-6 font-serif text-lg font-bold">Tutanaklar ({tut.length})</h4>
          <div className="mt-3 space-y-4">
            {tut.length ? tut.map((t) => <TutCard key={t.id} t={t} student={student} />) : <p className="text-sm text-muted-foreground">Kayıtlı tutanak yok.</p>}
          </div>
        </>
      )}

      <Sheet open={sheet === "edit"} onClose={() => setSheet(null)} title="Talebeyi Düzenle">
        <StudentForm initial={student} onSubmit={(s) => { store.updateStudent(id, s); setSheet(null); }} />
      </Sheet>
      <Sheet open={sheet === "missed-prayers"} onClose={() => setSheet(null)} title="Katılmadığı Namaz">
        <ul className="max-h-[65vh] overflow-y-auto divide-y divide-border">
          {missedPrayerDetails(rows).map((day) => (
            <li key={day.id} className="py-3">
              <p className="text-sm font-semibold">{new Intl.DateTimeFormat("tr-TR", { day: "numeric", month: "long", year: "numeric", weekday: "long" }).format(new Date(`${day.date}T12:00:00`))}</p>
              <p className="mt-1 text-sm text-muted-foreground">{day.prayers.join(", ")}</p>
            </li>
          ))}
        </ul>
      </Sheet>
      <Sheet open={sheet === "tutanak"} onClose={() => setSheet(null)} title="Yeni Tutanak">
        <TutanakForm onCancel={() => setSheet(null)} onSubmit={(t) => { store.addTutanak({ ...t, studentId: id }); setSheet(null); }} />
      </Sheet>
      {photoViewerOpen && student.photo && <StudentPhotoViewer storageName={student.photo.storageName} name={student.name} onClose={() => setPhotoViewerOpen(false)} />}
    </>
  );
}
