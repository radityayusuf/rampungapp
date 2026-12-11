import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/db';
import { pull, push, resetDb, signUp, team } from './helpers';

beforeEach(resetDb);

const project = (extra: Record<string, unknown> = {}) => [{ c: 'projects', id: 'p1', data: { id: 'p1', name: 'DPP APTIKOM 2026 - 2030', shortName: 'DPP APTIKOM 2026 - 2030', status: 'active', ...extra } }];
const got = async (token: string) => (await pull(token).expect(200)).body.collections.projects[0];

describe('pengaturan proyek: nama & kunci tiket', () => {
  it('ganti nama tersimpan; kunci tiket tetap walau nama berubah', async () => {
    const a = await signUp();
    await push(a.token, project()).expect(200);
    expect((await got(a.token)).key).toBeUndefined(); // belum dibekukan: dihitung dari nama

    await push(a.token, project({ name: 'Kepengurusan APTIKOM', shortName: 'Kepengurusan APTIKOM', key: 'DA22', description: 'Periode 2026–2030', startDate: '2026-01-01', dueDate: '2030-12-31' })).expect(200);
    expect(await got(a.token)).toMatchObject({ name: 'Kepengurusan APTIKOM', key: 'DA22', description: 'Periode 2026–2030', startDate: '2026-01-01', dueDate: '2030-12-31' });

    // Perubahan lain (mis. dokumen) tanpa menyebut kunci tidak menghapusnya.
    const { key: _k, ...rest } = await got(a.token);
    await push(a.token, [{ c: 'projects', id: 'p1', data: { ...rest, docsContent: 'baru' } }]).expect(200);
    expect((await got(a.token)).key).toBe('DA22');
  });

  it('kunci dinormalkan ke huruf besar; nilai tidak valid diabaikan', async () => {
    const a = await signUp();
    await push(a.token, project({ key: ' apt26 ' })).expect(200);
    expect((await got(a.token)).key).toBe('APT26');
    for (const bad of ['A', '1AB', 'AB-C', 'TERLALUPANJANG1', 'ÄBC', 5]) {
      await push(a.token, project({ key: bad })).expect(200);
      expect((await got(a.token)).key).toBeUndefined();
    }
    const row = await prisma.projects.findFirst({ where: { rid: 'p1' } });
    expect(row!.ticket_key).toBeNull();
  });

  it('anggota boleh mengganti nama & kunci, tetapi tetap tidak bisa mengubah status atau anggaran', async () => {
    const { owner, member } = await team();
    await push(owner.token, project({ budget: 5_000_000 })).expect(200);
    const seen = await got(member.token);
    await push(member.token, [{ c: 'projects', id: 'p1', data: { ...seen, name: 'Nama Baru', key: 'NB' } }]).expect(200);
    expect(await got(owner.token)).toMatchObject({ name: 'Nama Baru', key: 'NB', budget: 5_000_000 });
    await push(member.token, [{ c: 'projects', id: 'p1', data: { ...seen, name: 'X', status: 'completed' } }]).expect(403);
    await push(member.token, [{ c: 'projects', id: 'p1', data: { ...seen, name: '   ' } }]).expect(403); // nama wajib
  });
});
