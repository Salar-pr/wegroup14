/**
 * Messaging module - parent <-> school administration.
 *
 * The router surface lives at `/api/parent/messages` (see `routes/parent.routes.js`
 * for why there is no standalone `/api/messages` mount). The manager side is
 * exercised directly against `modules/messages/messages.service.js`, since the
 * admin router that will expose it belongs to another task.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { hasTestDatabase, migrateTestDatabase, prisma, resetDatabase } from '../helpers/db.js';
import { createSchoolFixtures } from './fixtures.js';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/utils/tokens.js';
import { getMessage, listMessages, sendMessage } from '../../src/modules/messages/messages.service.js';

const describeDb = hasTestDatabase ? describe : describe.skip;

describeDb('messaging (parent <-> administration)', () => {
  let app;
  let fixtures;
  let parentToken;
  let unrelatedParentToken;

  beforeAll(async () => {
    migrateTestDatabase();
    await resetDatabase();
    fixtures = await createSchoolFixtures();
    app = await createApp();

    parentToken = signAccessToken(fixtures.parentUser);
    unrelatedParentToken = signAccessToken(fixtures.unrelatedParentUser);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('lets a parent send a message to school administration', async () => {
    const response = await request(app)
      .post('/api/parent/messages')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ subject: 'سوال در مورد شهریه', body: 'سلام، می‌خواستم در مورد شهریه بپرسم.' });

    expect(response.status).toBe(201);
    expect(response.body.data.sender.id).toBe(fixtures.parentUser.id);
    expect(response.body.data.receiver.id).toBe(fixtures.manager.id);
    expect(response.body.data.receiver.role).toBe('MANAGER');
  });

  it('ignores a client-supplied receiverUserId for a parent sender (cannot message a teacher)', async () => {
    const response = await request(app)
      .post('/api/parent/messages')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ body: 'تلاش برای ارسال به معلم', receiverUserId: fixtures.teacherUser.id });

    expect(response.status).toBe(201);
    expect(response.body.data.receiver.id).toBe(fixtures.manager.id);
  });

  it("lets a parent retrieve their own conversation with administration", async () => {
    await request(app)
      .post('/api/parent/messages')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ body: 'پیام اول' });

    const list = await request(app)
      .get('/api/parent/messages')
      .set('Authorization', `Bearer ${parentToken}`);

    expect(list.status).toBe(200);
    expect(list.body.data.length).toBeGreaterThan(0);
    for (const message of list.body.data) {
      expect([message.sender.id, message.receiver.id]).toContain(fixtures.parentUser.id);
    }

    const detail = await request(app)
      .get(`/api/parent/messages/${list.body.data[0].id}`)
      .set('Authorization', `Bearer ${parentToken}`);
    expect(detail.status).toBe(200);
  });

  it('cannot access another family conversation', async () => {
    const sent = await request(app)
      .post('/api/parent/messages')
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ body: 'پیام خصوصی خانواده محمدی' });

    const unrelatedList = await request(app)
      .get('/api/parent/messages')
      .set('Authorization', `Bearer ${unrelatedParentToken}`);
    expect(unrelatedList.status).toBe(200);
    expect(unrelatedList.body.data.map((m) => m.id)).not.toContain(sent.body.data.id);

    const unrelatedDetail = await request(app)
      .get(`/api/parent/messages/${sent.body.data.id}`)
      .set('Authorization', `Bearer ${unrelatedParentToken}`);
    expect(unrelatedDetail.status).toBe(403);
  });

  it('allows the manager to access and respond within an authorized school conversation', async () => {
    const parentMessage = await sendMessage(
      { userId: fixtures.parentUser.id, role: 'PARENT' },
      { subject: 'سوال', body: 'یک سوال از مدیر' },
    );

    const managerAuth = { userId: fixtures.manager.id, role: 'MANAGER' };
    const { items } = await listMessages(managerAuth, { page: 1, pageSize: 20 });
    expect(items.map((m) => m.id)).toContain(parentMessage.id);

    const fetched = await getMessage(managerAuth, parentMessage.id);
    expect(fetched.id).toBe(parentMessage.id);

    const reply = await sendMessage(managerAuth, {
      subject: 'پاسخ',
      body: 'پاسخ مدیر مدرسه',
      receiverUserId: fixtures.parentUser.id,
    });
    expect(reply.sender.role).toBe('MANAGER');
    expect(reply.receiver.id).toBe(fixtures.parentUser.id);
  });

  it('the manager cannot message a teacher through this module (parents <-> admin only)', async () => {
    const managerAuth = { userId: fixtures.manager.id, role: 'MANAGER' };
    await expect(
      sendMessage(managerAuth, { body: 'پیام به معلم', receiverUserId: fixtures.teacherUser.id }),
    ).rejects.toThrow();
  });
});
