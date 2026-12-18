import { describe, expect, it, vi } from 'vitest';
import { MAX_HISTORY_SNAPSHOTS, MemoryLocalStore, Workspace } from '../src';
import type { Draft, Person } from '../src';
import { makeData, makePerson, NOW } from './helpers';

function newPerson(name: string): Person {
  return makePerson({ name });
}

describe('Workspace', () => {
  it('从空存储加载时返回空数据与 0 修订号', async () => {
    const ws = await Workspace.load(new MemoryLocalStore());
    const snap = ws.getSnapshot();
    expect(snap.revision).toBe(0);
    expect(snap.data.people).toEqual([]);
    expect(snap.data.schemaVersion).toBe(1);
    expect(snap.snapshots).toEqual([]);
  });

  it('mutate 克隆数据、递增修订号、记录快照、持久化并通知订阅者', async () => {
    const store = new MemoryLocalStore();
    const ws = await Workspace.load(store);
    const listener = vi.fn();
    const unsubscribe = ws.subscribe(listener);

    const result = await ws.mutate('新增人员', (draft) => {
      draft.people.push(newPerson('张三'));
    });
    expect(result.people).toHaveLength(1);
    expect(result.updatedAt).not.toBe(NOW);

    const snap = ws.getSnapshot();
    expect(snap.revision).toBe(1);
    expect(snap.data.people).toHaveLength(1);
    expect(snap.snapshots).toHaveLength(1);
    expect(snap.snapshots[0].label).toBe('新增人员');
    expect(snap.snapshots[0].data.people).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.snapshots.size).toBe(1);

    const loaded = await store.loadData();
    expect(loaded.revision).toBe(1);
    expect(loaded.data?.people[0].name).toBe('张三');

    unsubscribe();
    await ws.mutate('清空', (draft) => {
      draft.people = [];
    });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(ws.getSnapshot().revision).toBe(2);
  });

  it('mutate 回调返回新对象时替换原数据', async () => {
    const ws = await Workspace.load(new MemoryLocalStore());
    const replacement = makeData({ people: [newPerson('替换')] });
    const out = await ws.mutate('替换数据', () => replacement);
    expect(out.people[0].name).toBe('替换');
    expect(ws.getSnapshot().data.people[0].name).toBe('替换');
  });

  it('历史快照最多保留 30 份，并清理存储中的旧快照', async () => {
    const store = new MemoryLocalStore();
    const ws = await Workspace.load(store);
    for (let i = 0; i < MAX_HISTORY_SNAPSHOTS + 4; i++) {
      await ws.mutate(`变更 ${i}`, (draft) => {
        draft.people.push(newPerson(`人${i}`));
      });
    }
    const snap = ws.getSnapshot();
    expect(snap.snapshots).toHaveLength(MAX_HISTORY_SNAPSHOTS);
    expect(store.snapshots.size).toBe(MAX_HISTORY_SNAPSHOTS);
    // 最早保留的是第 4 次变更前的快照（标签「变更 4」）；快照数据是变更前的人员数
    expect(snap.snapshots[0].label).toBe('变更 4');
    expect(snap.snapshots[0].data.people).toHaveLength(4);
    expect(ws.getSnapshot().data.people).toHaveLength(MAX_HISTORY_SNAPSHOTS + 4);
    expect(ws.getSnapshot().revision).toBe(MAX_HISTORY_SNAPSHOTS + 4);
  });

  it('applyDraft 写入草稿并留下「AI 录入」快照；空选择不变更', async () => {
    const ws = await Workspace.load(new MemoryLocalStore());
    const draft: Draft = {
      id: 'd1',
      createdAt: NOW,
      source: 'files',
      attachmentIds: ['att1'],
      summary: '简历 1 份',
      items: [
        {
          id: 'i1',
          kind: 'create',
          personName: '李四',
          after: { name: '李四', department: '设计', skills: ['Figma'], status: 'active', projectRoles: [], custom: {} },
        },
      ],
      projectsToCreate: [],
      status: 'pending',
    };

    const empty = await ws.applyDraft(draft, []);
    expect(empty.applied).toBe(0);
    expect(ws.getSnapshot().revision).toBe(0);

    const res = await ws.applyDraft(draft, ['i1']);
    expect(res.applied).toBe(1);
    const snap = ws.getSnapshot();
    expect(snap.revision).toBe(1);
    expect(snap.data.people[0].name).toBe('李四');
    expect(snap.data.people[0].attachmentIds).toEqual(['att1']);
    expect(snap.snapshots[0].label).toBe('AI 录入：简历 1 份');
  });

  it('restoreSnapshot 恢复历史数据并生成新快照', async () => {
    const store = new MemoryLocalStore();
    const ws = await Workspace.load(store);
    await ws.mutate('第一步', (draft) => {
      draft.people.push(newPerson('甲'));
    });
    const snapshotId = ws.getSnapshot().snapshots[0].id;
    await ws.mutate('第二步', (draft) => {
      draft.people.push(newPerson('乙'));
    });
    expect(ws.getSnapshot().data.people).toHaveLength(2);

    expect(await ws.restoreSnapshot('not-exist')).toBe(false);

    expect(await ws.restoreSnapshot(snapshotId)).toBe(true);
    const snap = ws.getSnapshot();
    expect(snap.revision).toBe(3);
    expect(snap.data.people).toEqual([]);
    expect(snap.snapshots).toHaveLength(3);
    expect(snap.snapshots[2].label).toBe('恢复历史版本：第一步');
    expect(snap.snapshots[2].data.people).toHaveLength(2);
  });

  it('replaceFromRemote 以远端修订号替换本地并先留快照；importData 递增修订号', async () => {
    const store = new MemoryLocalStore();
    const ws = await Workspace.load(store);
    await ws.mutate('本地数据', (draft) => {
      draft.people.push(newPerson('本地'));
    });
    const remote = makeData({ people: [newPerson('远端')] });
    await ws.replaceFromRemote(remote, 7);
    let snap = ws.getSnapshot();
    expect(snap.revision).toBe(7);
    expect(snap.data.people[0].name).toBe('远端');
    expect(snap.snapshots[snap.snapshots.length - 1].label).toBe('同步前本地快照');
    expect(snap.snapshots[snap.snapshots.length - 1].data.people[0].name).toBe('本地');
    // 返回的数据是副本
    remote.people.push(newPerson('不应出现'));
    expect(ws.getSnapshot().data.people).toHaveLength(1);

    await ws.importData(makeData({ people: [newPerson('导入')] }));
    snap = ws.getSnapshot();
    expect(snap.revision).toBe(8);
    expect(snap.data.people[0].name).toBe('导入');
    expect(snap.snapshots[snap.snapshots.length - 1].label).toBe('导入备份');
  });

  it('资料附件：添加、标记解析、读取、写入与删除', async () => {
    const store = new MemoryLocalStore();
    const ws = await Workspace.load(store);
    await ws.mutate('初始化人员', (draft) => {
      draft.people.push(makePerson({ id: 'p1', name: '张三', attachmentIds: ['att1', 'att2'] }));
    });

    const blob = new Blob(['hello'], { type: 'text/plain' });
    await ws.addAttachment(
      { id: 'att1', name: '简历.txt', mime: 'text/plain', size: 5, uploadedAt: NOW, parsed: false },
      blob,
    );
    expect(ws.getSnapshot().data.attachments).toHaveLength(1);
    expect(ws.getSnapshot().snapshots.at(-1)?.label).toBe('添加资料：简历.txt');
    const stored = await ws.getAttachmentBlob('att1');
    expect(stored).toBeTruthy();
    expect(await stored!.text()).toBe('hello');

    await ws.markAttachmentParsed('att1');
    expect(ws.getSnapshot().data.attachments[0].parsed).toBe(true);
    const revBefore = ws.getSnapshot().revision;
    await ws.markAttachmentParsed('att1'); // 已解析则跳过
    await ws.markAttachmentParsed('not-exist');
    expect(ws.getSnapshot().revision).toBe(revBefore);

    await ws.putAttachmentBlob('att2', new Blob(['new']));
    expect(await (await ws.getAttachmentBlob('att2'))!.text()).toBe('new');

    await ws.removeAttachment('att1');
    expect(ws.getSnapshot().data.attachments).toHaveLength(0);
    expect(ws.getSnapshot().data.people[0].attachmentIds).toEqual(['att2']);
    expect(await store.getAttachmentBlob('att1')).toBeNull();
    await ws.removeAttachment('not-exist'); // 不存在则忽略

    // 清空数据保留自定义字段，删除本地附件文件
    await ws.mutate('加字段和资料', (draft) => {
      draft.customFields.push({ id: 'f1', label: '职级', type: 'text', options: [] });
      draft.projects.push({ id: 'j1', name: 'P', description: '', status: 'active', memberIds: [], createdAt: NOW, updatedAt: NOW });
      draft.attachments.push({ id: 'att2', name: '证书.pdf', mime: 'application/pdf', size: 3, uploadedAt: NOW, parsed: true });
    });
    await ws.clearAllData();
    const finalSnap = ws.getSnapshot();
    expect(finalSnap.data.people).toEqual([]);
    expect(finalSnap.data.projects).toEqual([]);
    expect(finalSnap.data.attachments).toEqual([]);
    expect(finalSnap.data.customFields).toHaveLength(1);
    expect(store.blobs.size).toBe(0);
  });

  it('load 会读取已有数据、修订号并按时间排序快照', async () => {
    const store = new MemoryLocalStore();
    const existing = makeData({ people: [newPerson('旧人')] });
    await store.saveData(existing, 5);
    await store.putSnapshot({ id: 's2', createdAt: '2026-01-02T00:00:00.000Z', label: '后', data: existing });
    await store.putSnapshot({ id: 's1', createdAt: '2026-01-01T00:00:00.000Z', label: '前', data: makeData() });

    const ws = await Workspace.load(store);
    const snap = ws.getSnapshot();
    expect(snap.revision).toBe(5);
    expect(snap.data.people[0].name).toBe('旧人');
    expect(snap.snapshots.map((s) => s.id)).toEqual(['s1', 's2']);
  });

  it('bulkUpdatePeople 一次变更只留一个快照；无实际变化时不产生快照', async () => {
    const store = new MemoryLocalStore();
    const ws = await Workspace.load(store);
    await ws.mutate('初始化', (draft) => {
      draft.people.push(
        makePerson({ id: 'p1', name: '甲', status: 'active', department: '研发' }),
        makePerson({ id: 'p2', name: '乙', status: 'active', department: '产品' }),
        makePerson({ id: 'p3', name: '丙', status: 'leave', department: '产品' }),
      );
    });
    const revBefore = ws.getSnapshot().revision;

    expect(await ws.bulkUpdatePeople(['p1', 'p2', 'not-exist'], { status: 'active' }, '无变化')).toBe(0);
    expect(ws.getSnapshot().revision).toBe(revBefore);

    expect(await ws.bulkUpdatePeople(['p1', 'p2'], { status: 'inactive', department: '平台部' }, '批量修改')).toBe(2);
    const snap = ws.getSnapshot();
    expect(snap.revision).toBe(revBefore + 1);
    expect(snap.snapshots).toHaveLength(2);
    expect(snap.snapshots.at(-1)?.label).toBe('批量修改');
    expect(snap.data.people.find((p) => p.id === 'p1')).toMatchObject({ status: 'inactive', department: '平台部' });
    expect(snap.data.people.find((p) => p.id === 'p2')).toMatchObject({ status: 'inactive', department: '平台部' });
    expect(snap.data.people.find((p) => p.id === 'p3')).toMatchObject({ status: 'leave', department: '产品' });

    expect(await ws.bulkUpdatePeople(['p1'], { department: '' }, '清空部门')).toBe(1);
    expect(ws.getSnapshot().data.people.find((p) => p.id === 'p1')?.department).toBeUndefined();
  });

  it('bulkDeletePeople 一次删除多人并清理项目成员', async () => {
    const ws = await Workspace.load(new MemoryLocalStore());
    await ws.mutate('初始化', (draft) => {
      draft.people.push(
        makePerson({ id: 'p1', name: '甲' }),
        makePerson({ id: 'p2', name: '乙' }),
        makePerson({ id: 'p3', name: '丙' }),
      );
      draft.projects.push({
        id: 'j1',
        name: '项目一',
        description: '',
        status: 'active',
        memberIds: ['p1', 'p3'],
        createdAt: NOW,
        updatedAt: NOW,
      });
    });
    expect(await ws.bulkDeletePeople([])).toBe(0);
    const revBefore = ws.getSnapshot().revision;
    expect(await ws.bulkDeletePeople(['p1', 'p2', 'not-exist'])).toBe(2);
    const snap = ws.getSnapshot();
    expect(snap.revision).toBe(revBefore + 1);
    expect(snap.data.people.map((p) => p.name)).toEqual(['丙']);
    expect(snap.data.projects[0].memberIds).toEqual(['p3']);
    expect(snap.snapshots.at(-1)?.label).toBe('批量删除人员：2 人');
  });

  it('importPeople 写入校验通过的行并留下快照；无写入时不产生快照', async () => {
    const ws = await Workspace.load(new MemoryLocalStore());
    const rows = [
      {
        rowNumber: 2,
        name: '张三',
        input: { name: '张三', department: '研发部' },
        projects: [{ name: '新项目', role: '前端' }],
        issues: [],
      },
      {
        rowNumber: 3,
        name: '坏行',
        input: { name: '坏行' },
        projects: [],
        issues: [{ code: 'invalid_status' as const, field: '任职状态', value: '未知' }],
      },
    ];
    const res = await ws.importPeople(rows, 'skip');
    expect(res.created).toBe(1);
    const snap = ws.getSnapshot();
    expect(snap.revision).toBe(1);
    expect(snap.data.people[0].name).toBe('张三');
    expect(snap.data.projects[0].name).toBe('新项目');
    expect(snap.snapshots[0].label).toBe('导入人员：新增 1，更新 0');

    const rev = snap.revision;
    const none = await ws.importPeople([rows[1]], 'skip');
    expect(none.created + none.updated).toBe(0);
    expect(ws.getSnapshot().revision).toBe(rev);
  });

  it('pruneSnapshots 只保留最近 N 份快照并删除存储中的旧快照，不影响当前数据', async () => {
    const store = new MemoryLocalStore();
    const ws = await Workspace.load(store);
    for (let i = 0; i < 8; i++) {
      await ws.mutate(`变更 ${i}`, (draft) => {
        draft.people.push(newPerson(`人${i}`));
      });
    }
    const listener = vi.fn();
    ws.subscribe(listener);
    expect(ws.getSnapshot().snapshots).toHaveLength(8);

    expect(await ws.pruneSnapshots(5)).toBe(3);
    const snap = ws.getSnapshot();
    expect(snap.snapshots).toHaveLength(5);
    expect(snap.snapshots.map((s) => s.label)).toEqual(['变更 3', '变更 4', '变更 5', '变更 6', '变更 7']);
    expect(store.snapshots.size).toBe(5);
    expect(snap.data.people).toHaveLength(8);
    expect(snap.revision).toBe(8);
    expect(listener).toHaveBeenCalledTimes(1);

    expect(await ws.pruneSnapshots(0)).toBe(5);
    expect(ws.getSnapshot().snapshots).toEqual([]);
    expect(store.snapshots.size).toBe(0);
    expect(ws.getSnapshot().data.people).toHaveLength(8);
    expect(await ws.pruneSnapshots(5)).toBe(0);
  });
});