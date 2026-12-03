/**
 * Parent API — integration tests against a real PostgreSQL test database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { hasTestDatabase, migrateTestDatabase, prisma, resetDatabase } from '../helpers/db.js';
import { createSchoolFixtures } from '../integration/fixtures.js';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/utils/tokens.js';

const describeDb = hasTestDatabase ? describe : describe.skip;

describeDb('parent API', () => {
  let app;
  let fixtures;
  let parentToken;
  let unrelatedParentToken;
  let studentToken;

  beforeAll(async () => {
    migrateTestDatabase();
    await resetDatabase();
    fixtures = await createSchoolFixtures();
    app = await createApp();

    parentToken = signAccessToken(fixtures.parentUser);
    unrelatedParentToken = signAccessToken(fixtures.unrelatedParentUser);
    studentToken = signAccessToken(fixtures.studentUser);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('retrieves the authenticated parent own profile', async () => {
    const response = await request(app)
      .get('/api/parent/profile')
      .set('Authorization', `Bearer ${parentToken}`);

    expect(response.status).toBe(200);
    expect(response.body.data.user.nationalId).toBe(fixtures.parentUser.nationalId);
  });

  it('retrieves every linked child (a parent may have more than one)', async () => {
    const response = await request(app)
      .get('/api/parent/children')
      .set('Authorization', `Bearer ${parentToken}`);

    expect(response.status).toBe(200);
    const studentIds = response.body.data.map((link) => link.student.id);
    expect(studentIds).toEqual(
      expect.arrayContaining([fixtures.student.id, fixtures.otherStudent.id]),
    );
  });

  it('switches between linked children and sees each child distinct data', async () => {
    const firstChild = await request(app)
      .get(`/api/parent/children/${fixtures.student.id}/grades`)
      .set('Authorization', `Bearer ${parentToken}`);
    const secondChild = await request(app)
      .get(`/api/parent/children/${fixtures.otherStudent.id}/grades`)
      .set('Authorization', `Bearer ${parentToken}`);

    expect(firstChild.status).toBe(200);
    expect(secondChild.status).toBe(200);
    expect(firstChild.body.data.grades.map((g) => g.id)).toEqual([fixtures.grade.id]);
    expect(secondChild.body.data.grades.map((g) => g.id)).toEqual([fixtures.otherGrade.id]);
  });

  it("retrieves a linked child's attendance", async () => {
    const response = await request(app)
      .get(`/api/parent/children/${fixtures.student.id}/attendance`)
      .set('Authorization', `Bearer ${parentToken}`);

    expect(response.status).toBe(200);
    expect(response.body.data.stats.totalDays).toBe(2);
  });

  it("retrieves a linked child's homework", async () => {
    const response = await request(app)
      .get(`/api/parent/children/${fixtures.student.id}/homework`)
      .set('Authorization', `Bearer ${parentToken}`);

    expect(response.status).toBe(200);
    expect(response.body.data.map((item) => item.id)).toContain(fixtures.futureHomework.id);
  });

  it("retrieves a linked child's financial information, read-only", async () => {
    const response = await request(app)
      .get(`/api/parent/children/${fixtures.student.id}/finance`)
      .set('Authorization', `Bearer ${parentToken}`);

    expect(response.status).toBe(200);
    expect(response.body.data.payments.map((p) => p.id)).toContain(fixtures.payment.id);
    expect(response.body.data.outstandingBalance).toBe(1_000_000);
  });

  it('never returns financial records belonging to another family', async () => {
    const response = await request(app)
      .get(`/api/parent/children/${fixtures.otherStudent.id}/finance`)
      .set('Authorization', `Bearer ${unrelatedParentToken}`);

    expect(response.status).toBe(403);
  });

  it('cannot access an unrelated student by changing the URL', async () => {
    const response = await request(app)
      .get(`/api/parent/children/${fixtures.student.id}`)
      .set('Authorization', `Bearer ${unrelatedParentToken}`);

    expect(response.status).toBe(403);
  });

  it('cannot reach a non-existent / forged student id either', async () => {
    const response = await request(app)
      .get('/api/parent/children/00000000-0000-0000-0000-000000000000/grades')
      .set('Authorization', `Bearer ${parentToken}`);

    expect(response.status).toBe(403);
  });

  it('exposes no endpoint to edit grades or attendance (parents are read-only)', async () => {
    const gradeWrite = await request(app)
      .post(`/api/parent/children/${fixtures.student.id}/grades`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ score: 20 });
    expect(gradeWrite.status).toBe(404);

    const attendanceWrite = await request(app)
      .post(`/api/parent/children/${fixtures.student.id}/attendance`)
      .set('Authorization', `Bearer ${parentToken}`)
      .send({ status: 'PRESENT' });
    expect(attendanceWrite.status).toBe(404);
  });

  it('only shows announcements targeted at parents (or ALL / their children classrooms)', async () => {
    const response = await request(app)
      .get('/api/parent/announcements')
      .set('Authorization', `Bearer ${parentToken}`);

    expect(response.status).toBe(200);
    const ids = response.body.data.map((a) => a.id);
    expect(ids).toContain(fixtures.parentsAnnouncement.id);
    expect(ids).not.toContain(fixtures.teachersOnlyAnnouncement.id);
  });

  it('a non-parent role cannot call the parent router', async () => {
    const response = await request(app)
      .get('/api/parent/profile')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(response.status).toBe(403);
  });
});
