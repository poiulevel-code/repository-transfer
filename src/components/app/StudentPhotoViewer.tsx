import { useEffect, useRef, useState } from "react";
import { useRouter } from "@tanstack/react-router";
import * as Dialog from "@radix-ui/react-dialog";
import { Button } from "@/components/ui/button";
import { studentPhotoUrl } from "@/lib/student-photo";

export function StudentPhotoViewer({ storageName, name, onClose }: { storageName: string; name: string; onClose: () => void }) {
  const { history } = useRouter();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading");

  useEffect(() => {
    // A same-page history entry lets Back dismiss the photo rather than the page.
    history.push(history.location.href, history.location.state);
    return history.subscribe(({ action }) => {
      if (action.type === "BACK" || action.type === "GO" || action.type === "FORWARD") closeRef.current();
    });
  }, [history]);

  const close = () => history.back();

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) close(); }}>
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-y-0 left-1/2 z-[100] flex w-screen -translate-x-1/2 items-center justify-center bg-photo-viewer text-photo-viewer-foreground"
          onClick={(event) => { if (event.target === event.currentTarget) close(); }}
        >
          <Dialog.Title className="sr-only">{name} fotoğrafı</Dialog.Title>
          <Button variant="ghost" onClick={close} className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] z-10 text-photo-viewer-foreground hover:bg-photo-viewer-control hover:text-photo-viewer-foreground">Kapat</Button>
          {status !== "loaded" && <p role="status" className="pointer-events-none absolute text-sm">{status === "error" ? "Fotoğraf yüklenemedi" : "yükleniyor"}</p>}
          <img
            src={studentPhotoUrl(storageName)}
            alt={`${name} fotoğrafı`}
            className={`max-h-[calc(100dvh-8rem)] max-w-full object-contain ${status !== "loaded" ? "invisible" : ""}`}
            onLoad={() => setStatus("loaded")}
            onError={() => setStatus("error")}
            onClick={(event) => event.stopPropagation()}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}