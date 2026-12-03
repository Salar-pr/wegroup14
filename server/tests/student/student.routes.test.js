/**
 * Student API — integration tests against a real PostgreSQL test database.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { hasTestDatabase, migrateTestDatabase, prisma, resetDatabase } from '../helpers/db.js';
import { createSchoolFixtures } from '../integration/fixtures.js';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/utils/tokens.js';

const describeDb = hasTestDatabase ? describe : describe.skip;

describeDb('student API', () => {
  let app;
  let fixtures;
  let studentToken;
  let otherStudentToken;
  let parentToken;

  beforeAll(async () => {
    migrateTestDatabase();
    await resetDatabase();
    fixtures = await createSchoolFixtures();
    app = await createApp();

    studentToken = signAccessToken(fixtures.studentUser);
    otherStudentToken = signAccessToken(fixtures.otherStudentUser);
    parentToken = signAccessToken(fixtures.parentUser);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('retrieves the authenticated student own profile (never an id from the request)', async () => {
    const response = await request(app)
      .get('/api/student/profile')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(response.status).toBe(200);
    expect(response.body.data.id).toBe(fixtures.student.id);
    expect(response.body.data.user.nationalId).toBe(fixtures.studentUser.nationalId);
    expect(response.body.data.user.passwordHash).toBeUndefined();
    expect(response.body.data.parents[0].contact.firstName).toBe(fixtures.parentUser.firstName);
  });

  it('retrieves only the authenticated student own grades, with computed averages', async () => {
    const response = await request(app)
      .get('/api/student/grades')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(response.status).toBe(200);
    const ids = response.body.data.grades.map((grade) => grade.id);
    expect(ids).toContain(fixtures.grade.id);
    expect(ids).not.toContain(fixtures.otherGrade.id);
    expect(response.body.data.overallAverage).toBe(18);
  });

  it('retrieves only the authenticated student own attendance, with stats', async () => {
    const response = await request(app)
      .get('/api/student/attendance')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(response.status).toBe(200);
    expect(response.body.data.stats).toMatchObject({ totalDays: 2, present: 1, absent: 1 });
  });

  it('retrieves the authenticated student own weekly schedule', async () => {
    const response = await request(app)
      .get('/api/student/schedule')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].subject.id).toBe(fixtures.subject.id);
  });

  it('a student never sees another student information (schedule/grades are scoped server-side)', async () => {
    const gradesResponse = await request(app)
      .get('/api/student/grades')
      .set('Authorization', `Bearer ${otherStudentToken}`);
    expect(gradesResponse.status).toBe(200);
    expect(gradesResponse.body.data.grades.map((g) => g.id)).toEqual([fixtures.otherGrade.id]);
  });

  it('a student cannot read or submit homework belonging to another classroom', async () => {
    const detailResponse = await request(app)
      .get(`/api/student/homework/${fixtures.otherClassHomework.id}`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(detailResponse.status).toBe(403);

    const submitResponse = await request(app)
      .post(`/api/student/homework/${fixtures.otherClassHomework.id}/submissions`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ answerText: 'تلاش برای تقلب' });
    expect(submitResponse.status).toBe(403);
  });

  it('a student can submit their own assigned homework', async () => {
    const response = await request(app)
      .post(`/api/student/homework/${fixtures.futureHomework.id}/submissions`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ answerText: 'پاسخ کامل تمرین' });

    expect(response.status).toBe(201);
    expect(response.body.data.status).toBe('SUBMITTED');

    const submission = await prisma.homeworkSubmission.findUnique({
      where: {
        submission_homework_student_unique: {
          homeworkId: fixtures.futureHomework.id,
          studentProfileId: fixtures.student.id,
        },
      },
    });
    expect(submission?.status).toBe('SUBMITTED');
  });

  it('exposes no endpoint to edit grades or attendance (students are read-only)', async () => {
    const gradeWrite = await request(app)
      .post('/api/student/grades')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ score: 20 });
    expect(gradeWrite.status).toBe(404);

    const attendanceWrite = await request(app)
      .post('/api/student/attendance')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ status: 'PRESENT' });
    expect(attendanceWrite.status).toBe(404);
  });

  it('only shows announcements targeted at students (or ALL / their classroom)', async () => {
    const response = await request(app)
      .get('/api/student/announcements')
      .set('Authorization', `Bearer ${studentToken}`);

    expect(response.status).toBe(200);
    const ids = response.body.data.map((a) => a.id);
    expect(ids).toContain(fixtures.studentsAnnouncement.id);
    expect(ids).not.toContain(fixtures.teachersOnlyAnnouncement.id);
    expect(ids).not.toContain(fixtures.parentsAnnouncement.id);
  });

  it('a non-student role cannot call the student router', async () => {
    const response = await request(app)
      .get('/api/student/profile')
      .set('Authorization', `Bearer ${parentToken}`);
    expect(response.status).toBe(403);
  });
});
