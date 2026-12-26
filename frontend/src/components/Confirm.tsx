import React, { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';

const EXIT_MS = 180;
/** Konfirmasi otomatis ditutup (dianggap batal) bila dibiarkan beberapa detik. */
const AUTO_CLOSE_MS = 4000;

/** Menentukan label tombol konfirmasi dari pesan (kata pertama).
 * Jika tidak ada parameter kedua, kata pertama pesan akan digunakan. */
function getConfirmLabel(message: string): string {
  const firstWord = message.trim().split(/\s+/)[0];
  // Jika kata pertama sudah mirip dengan kata-kata aksi umum, gunakan 그대로.
  // Jika tidak, kapitalisasi pertama huruf untuk konsistensi tampilan.
  const commonLabels = ['Hapus', 'Batalkan', 'Tandai', 'Kembalikan', 'Selesaikan', 'Isi'];
  if (commonLabels.includes(firstWord)) return firstWord;
  return firstWord.charAt(0).toUpperCase() + firstWord.slice(1);
}

/** Isi toast konfirmasi dengan animasi masuk/keluar sendiri agar tidak menunggu timer react-hot-toast. */
const ConfirmToast: React.FC<{ toastId: string; message: string; onResult: (v: boolean) => void }> = ({ toastId, message, onResult }) => {
  const [shown, setShown] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const done = useRef(false);

  // Animasi masuk: render dulu posisi tersembunyi, lalu transisi ke posisi akhir.
  useEffect(() => {
    const raf = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  const close = (v: boolean) => {
    if (done.current) return;
    done.current = true;
    setLeaving(true);
    setShown(false);
    // Lanjutkan aksi dan hapus toast langsung agar konfirmasi tidak tertinggal/berulang.
    onResult(v);
    toast.remove(toastId);
  };

  // Auto-dismiss beberapa detik: toast hilang sendiri, dianggap batal.
  useEffect(() => {
    const timer = window.setTimeout(() => close(false), AUTO_CLOSE_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = shown && !leaving;
  return (
    <div
      className="w-[340px] max-w-[calc(100vw-2rem)] rounded-2xl border border-line bg-white p-4 shadow-pop"
      style={{ transition: `opacity ${EXIT_MS}ms ease, transform ${EXIT_MS}ms ease`, opacity: visible ? 1 : 0, transform: visible ? 'translateY(0) scale(1)' : 'translateY(10px) scale(0.97)' }}
      role="alertdialog"
      aria-label="Konfirmasi"
    >
      <div className="text-[14px] font-bold text-arang">Konfirmasi</div>
      <p className="mt-1.5 text-[13px] leading-relaxed text-arang-body">{message}</p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => close(false)}>Batal</button>
        <button type="button" className="btn btn-sm bg-danger text-white hover:bg-danger/90" onClick={() => close(true)}>{getConfirmLabel(message)}</button>
      </div>
    </div>
  );
};

/** Hanya satu konfirmasi aktif pada satu waktu. */
let active: { id: string; resolve: (v: boolean) => void } | null = null;

/** Konfirmasi hapus/aksi sensitif via react-hot-toast (kanan bawah). */
export function confirmDialog(message: string, confirmLabel?: string): Promise<boolean> {
  return new Promise((resolve) => {
    // Konfirmasi baru menggantikan yang lama (yang lama dianggap batal) agar tidak menumpuk.
    if (active) {
      const old = active;
      active = null;
      toast.remove(old.id);
      old.resolve(false);
    }
    const id = toast.custom(
      (t) => (
        <ConfirmToast
          toastId={t.id}
          message={message}
          onResult={(v) => {
            if (active?.id === t.id) active = null;
            resolve(v);
          }}
        />
      ),
      { duration: AUTO_CLOSE_MS + 500, removeDelay: 0, position: 'bottom-right' }
    );
    active = { id, resolve };
  });
}

// Kompatibilitas: tidak perlu lagi dipasang, tapi diekspor agar import lama aman.
export const ConfirmHost = () => null;
