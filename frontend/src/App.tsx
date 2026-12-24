import React, { Suspense, lazy, useEffect } from 'react';
import { AppShell } from './components/AppShell';
import { GlobalModals } from './components/Modals';
import { Toasts } from './components/ui';
import { LogoMark, LogoWordmark } from './components/Logo';
import { Toaster } from 'react-hot-toast';
import { ShieldCheck } from 'lucide-react';
import { ConfirmHost } from './components/Confirm';
// Komponen halaman punya props berbeda-beda, jadi tipe props di sini sengaja longgar.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const lazyPage = <K extends string>(load: () => Promise<Record<K, React.ComponentType<any>>>, key: K) =>
  lazy(() => load().then((m) => ({ default: m[key] })));

const Landing = lazyPage(() => import('./pages/Landing'), 'Landing');
const Login = lazyPage(() => import('./pages/Login'), 'Login');
const JoinPage = lazyPage(() => import('./pages/JoinPage'), 'JoinPage');
const DashboardPage = lazyPage(() => import('./pages/CorePages'), 'DashboardPage');
const HomePage = lazyPage(() => import('./pages/CorePages'), 'HomePage');
const InboxPage = lazyPage(() => import('./pages/CorePages'), 'InboxPage');
const MyTasksPage = lazyPage(() => import('./pages/CorePages'), 'MyTasksPage');
const TaskPage = lazyPage(() => import('./pages/TaskPage'), 'TaskPage');
const CrmPage = lazyPage(() => import('./pages/ModulePages'), 'CrmPage');
const FinancePage = lazyPage(() => import('./pages/FinancePage'), 'FinancePage');
const SdmPage = lazyPage(() => import('./pages/ModulePages'), 'SdmPage');
const TimePage = lazyPage(() => import('./pages/ModulePages'), 'TimePage');
const SettingsPage = lazyPage(() => import('./pages/SettingsPage'), 'SettingsPage');
const MembersPage = lazyPage(() => import('./pages/MembersPage'), 'MembersPage');
const AutomationPage = lazyPage(() => import('./pages/AutomationPage'), 'AutomationPage');
const SpacesPage = lazyPage(() => import('./pages/SpacesPage'), 'SpacesPage');
const TemplatesPage = lazyPage(() => import('./pages/TemplatesPage'), 'TemplatesPage');
const IntegrationsPage = lazyPage(() => import('./pages/IntegrationsPage'), 'IntegrationsPage');
const PortalPage = lazyPage(() => import('./pages/PortalPage'), 'PortalPage');
const ForgotPage = lazyPage(() => import('./pages/PasswordPages'), 'ForgotPage');
const ResetPage = lazyPage(() => import('./pages/PasswordPages'), 'ResetPage');
const AdminConsole = lazyPage(() => import('./pages/AdminConsole'), 'AdminConsole');

const TITLES: Record<string, string> = {
  landing: 'Dari Ide Sampai Rampung', login: 'Masuk', gabung: 'Gabung ke tim', lupa: 'Lupa kata sandi', reset: 'Kata sandi baru', portal: 'Portal klien',
  beranda: 'Beranda', 'tugas-saya': 'Tugas Saya', inbox: 'Inbox', dashboard: 'Dashboard', tugas: 'Tugas', time: 'Time Tracking',
  crm: 'CRM Klien', keuangan: 'Keuangan', sdm: 'SDM', pengaturan: 'Pengaturan', anggota: 'Anggota', otomasi: 'Otomasi', space: 'Space', template: 'Template proyek', integrasi: 'Integrasi', admin: 'Panel Superadmin', notfound: 'Halaman tidak ditemukan',
};

const Loading: React.FC = () => <div className="flex min-h-[40vh] items-center justify-center text-sm text-arang-muted" role="status">Memuat...</div>;

const AccessDenied: React.FC<{ note?: string }> = ({ note }) => (
  <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 px-6 text-center">
    <ShieldCheck size={34} className="text-arang-muted" />
    <h1 className="m-0 text-xl font-bold">Akses ditolak</h1>
    <p className="m-0 max-w-md text-sm text-arang-muted">{note ?? 'Peran Anda di workspace ini tidak memiliki izin untuk membuka halaman tersebut. Hubungi Pemilik workspace untuk mengubah akses peran.'}</p>
    <a className="btn btn-primary mt-2" href="#/beranda">Ke Beranda</a>
  </div>
);

/** Izin halaman yang dibutuhkan tiap rute workspace (selain halaman profil/pengaturan pribadi). */
const PAGE_PERMISSION: Partial<Record<string, string>> = {
  beranda: 'beranda.view',
  'tugas-saya': 'tugas_saya.view',
  inbox: 'inbox.view',
  dashboard: 'proyek.view',
  tugas: 'proyek.view',
  space: 'proyek.view',
  time: 'waktu.view',
  crm: 'crm.view',
  keuangan: 'keuangan.view',
  sdm: 'sdm.view',
  otomasi: 'otomasi.view',
  template: 'template.view',
  integrasi: 'integrasi.view',
};

const NotFound: React.FC = () => (
  <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-6 text-center">
    <span className="text-5xl font-extrabold" style={{ color: '#0B7A6B' }}>404</span>
    <h1 className="m-0 text-xl font-extrabold">Halaman tidak ditemukan</h1>
    <p className="m-0 max-w-sm text-sm text-arang-muted">Alamat yang Anda buka tidak ada atau sudah dipindahkan.</p>
    <a className="btn btn-primary mt-2" href="#/beranda">Ke beranda</a>
  </div>
);

import { useApp } from './store/AppContext';
import { go, href, useRoute } from './store/router';

/** Satu konfigurasi toast untuk seluruh aplikasi; toast selalu hilang otomatis. */
const AppToaster: React.FC = () => (
  <Toaster
    position="top-right"
    toastOptions={{
      duration: 3000,
      removeDelay: 0,
      style: { borderRadius: '12px', background: '#1F2933', color: '#fff', fontSize: '13px', fontWeight: 500 },
      success: { iconTheme: { primary: '#0F9D8A', secondary: '#fff' }, style: { borderRadius: '12px', background: '#0F9D8A', color: '#fff', fontWeight: 600 } },
      error: { iconTheme: { primary: '#fff', secondary: '#DC2626' }, style: { borderRadius: '12px', background: '#DC2626', color: '#fff', fontWeight: 600 } },
    }}
  />
);


export const App: React.FC = () => {
  const route = useRoute();
  const { loggedIn, booting, account, can } = useApp();
  const isSuper = account?.is_superadmin === true;
  const isPublic = route.page === 'landing' || route.page === 'login' || route.page === 'gabung' || route.page === 'portal' || route.page === 'lupa' || route.page === 'reset';

  useEffect(() => {
    if (booting) return;
    if (!loggedIn && !isPublic) go(href.masuk);
    // Superadmin mendarat di panelnya sendiri; pengguna biasa di workspace.
    if (loggedIn && route.page === 'login') go(isSuper ? href.admin() : href.beranda);
  }, [loggedIn, booting, isPublic, route.page, isSuper]);

  useEffect(() => {
    document.title = `${TITLES[route.page] ?? 'Rampung'} · Rampung`;
  }, [route.page]);

  if (booting) return (
    <div className="splash fixed inset-0 flex flex-col items-center justify-center gap-7" role="status" aria-label="Memuat workspace">
      <LogoMark size={76} tone="white" />
      <LogoWordmark size={36} tone="white" />
      <span className="absolute bottom-10 text-[14px] font-medium" style={{ color: 'rgba(255,255,255,.82)' }}>Dari Ide Sampai Rampung.</span>
    </div>
  );

  let body: React.ReactNode;
  switch (route.page) {
    case 'notfound': return <NotFound />;
    case 'landing': return <Suspense fallback={<Loading />}><Landing /><AppToaster /></Suspense>;
    case 'login': return <Suspense fallback={<Loading />}><Login mode={route.mode} /><AppToaster /></Suspense>;
    case 'gabung': return loggedIn
      ? <Suspense fallback={<Loading />}><JoinPage token={route.token} /><AppToaster /></Suspense>
      : <Suspense fallback={<Loading />}><Login mode="daftar" invite={route.token} /><AppToaster /></Suspense>;
    case 'portal': return <Suspense fallback={<Loading />}><PortalPage token={route.token} /></Suspense>;
    case 'lupa': return <Suspense fallback={<Loading />}><ForgotPage /></Suspense>;
    case 'reset': return <Suspense fallback={<Loading />}><ResetPage token={route.token} email={route.email} /><AppToaster /></Suspense>;
    case 'admin':
      // Panel Superadmin berdiri sendiri: tidak memakai kerangka workspace.
      return loggedIn ? <Suspense fallback={<Loading />}><AdminConsole section={route.section} /><AppToaster /></Suspense> : null;
    case 'beranda': body = <HomePage />; break;
    case 'tugas-saya': body = <MyTasksPage />; break;
    case 'inbox': body = <InboxPage />; break;
    case 'dashboard': body = <DashboardPage projectId={route.projectId} view={route.view} />; break;
    case 'tugas': body = <TaskPage taskId={route.taskId} />; break;
    case 'time': body = <TimePage />; break;
    case 'crm': body = <CrmPage tab={route.tab} />; break;
    case 'keuangan': body = <FinancePage />; break;
    case 'sdm': body = <SdmPage />; break;
    case 'pengaturan': body = <SettingsPage />; break;
    case 'anggota':
      if (route.tab === 'peran') {
        body = (can('peran.manage') || can('anggota.view'))
          ? <MembersPage />
          : <AccessDenied note="Halaman Peran & akses membutuhkan izin mengelola peran atau melihat anggota." />;
      } else {
        body = can('anggota.view') ? <MembersPage /> : <AccessDenied note="Halaman Anggota membutuhkan izin melihat anggota." />;
      }
      break;
    case 'otomasi': body = <AutomationPage />; break;
    case 'space': body = <SpacesPage />; break;
    case 'template': body = <TemplatesPage />; break;
    case 'integrasi': body = <IntegrationsPage />; break;
  }
  if (!loggedIn) return null;

  const neededPerm = PAGE_PERMISSION[route.page];
  if (neededPerm && !can(neededPerm)) {
    body = <AccessDenied />;
  }

  return (
    <>
      <AppShell route={route}><Suspense fallback={<Loading />}>{body}</Suspense></AppShell>
      <GlobalModals />
      <ConfirmHost />
      <AppToaster />
    </>
  );
};
