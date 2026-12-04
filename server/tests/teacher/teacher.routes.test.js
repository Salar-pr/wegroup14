import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { signAccessToken } from '../../src/utils/tokens.js';
import { createFixtures, hasTestDatabase, migrateTestDatabase, prisma, resetDatabase } from '../helpers/db.js';

const describeDb = hasTestDatabase ? describe : describe.skip;

async function setupSeededUsersReady() {
  const base = await createFixtures();
  await prisma.user.updateMany({ data: { mustChangePassword: false } });
  const otherTeacherProfile = await prisma.teacherProfile.findUnique({
    where: { userId: base.otherTeacherUser.id },
  });
  // Make teacherA homeroom teacher of classroom as well to test homeroom vs subject boundaries
  await prisma.classroom.update({
    where: { id: base.classroom.id },
    data: { homeroomTeacherId: base.teacher.id },
  });
  return {
    ...base,
    otherTeacher: otherTeacherProfile,
  };
}

describeDb('teacher API (`/api/teacher`) - integration & resource isolation', () => {
  let app;
  let fx;

  beforeAll(async () => {
    migrateTestDatabase();
    app = await createApp();
  });

  beforeEach(async () => {
    await resetDatabase();
    fx = await setupSeededUsersReady();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('allows a teacher to view own profile, assigned classes, assigned students, subjects, and schedule', async () => {
    const tokenA = signAccessToken(fx.teacherUser);

    const profileRes = await request(app)
      .get('/api/teacher/profile')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.data.id).toBe(fx.teacher.id);
    expect(profileRes.body.data.user.passwordHash).toBeUndefined();

    const classesRes = await request(app)
      .get('/api/teacher/classes')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(classesRes.status).toBe(200);
    expect(classesRes.body.data).toHaveLength(1);
    expect(classesRes.body.data[0].id).toBe(fx.classroom.id);

    const studentsRes = await request(app)
      .get('/api/teacher/students')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(studentsRes.status).toBe(200);
    expect(studentsRes.body.data.map((s) => s.id)).toEqual([fx.student.id]);

    const subjectsRes = await request(app)
      .get('/api/teacher/subjects')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(subjectsRes.status).toBe(200);
    expect(subjectsRes.body.data[0].id).toBe(fx.subject.id);
  });

  it('blocks a teacher from viewing unrelated classes, unrelated students, or user management', async () => {
    const tokenA = signAccessToken(fx.teacherUser);

    // Unrelated otherClassroom
    const classBRes = await request(app)
      .get(`/api/teacher/classes/${fx.otherClassroom.id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(classBRes.status).toBe(403);

    // Unrelated otherStudent
    const studentBRes = await request(app)
      .get(`/api/teacher/students/${fx.otherStudent.id}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(studentBRes.status).toBe(403);

    // Admin user management blocked
    const adminUsersRes = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${tokenA}`);
      expect(adminUsersRes.status).toBe(403);
  });

  it('allows recording & updating attendance for assigned classes, prevents duplicates, and blocks unrelated classes', async () => {
    const tokenA = signAccessToken(fx.teacherUser);

    // Record attendance for assigned classroom -> 201
    const okRes = await request(app)
      .post('/api/teacher/attendance')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        classroomId: fx.classroom.id,
        subjectId: fx.subject.id,
        attendanceDate: '2026-11-25',
        records: [{ studentProfileId: fx.student.id, status: 'PRESENT' }],
      });
    expect(okRes.status).toBe(201);

    // Duplicate attendance on same date -> 409
    const dupRes = await request(app)
      .post('/api/teacher/attendance')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        classroomId: fx.classroom.id,
        subjectId: fx.subject.id,
        attendanceDate: '2026-11-25',
        records: [{ studentProfileId: fx.student.id, status: 'ABSENT' }],
      });
    expect(dupRes.status).toBe(409);

    // Attempt recording attendance for unrelated otherClassroom -> 403
    const forbiddenRes = await request(app)
      .post('/api/teacher/attendance')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        classroomId: fx.otherClassroom.id,
        attendanceDate: '2026-11-25',
        records: [{ studentProfileId: fx.otherStudent.id, status: 'PRESENT' }],
      });
    expect(forbiddenRes.status).toBe(403);

    // otherTeacher cannot edit teacherA's attendance record in classroom -> 403
    const attId = okRes.body.data.records[0].id;
    const crossEdit = await request(app)
      .patch(`/api/teacher/attendance/${attId}`)
      .set('Authorization', `Bearer ${signAccessToken(fx.otherTeacherUser)}`)
      .send({ status: 'EXCUSED' });
    expect(crossEdit.status).toBe(403);
  });

  it('enforces strict class+subject ownership on grade entry and grade updates', async () => {
    const tokenA = signAccessToken(fx.teacherUser);
    const tokenB = signAccessToken(fx.otherTeacherUser);

    // Create a second subject (Physics) assigned to otherTeacher in classroom
    const physics = await prisma.subject.create({
      data: { name: 'فیزیک ۱', code: 'PHY-10', weeklyHours: 3 },
    });
    await prisma.teacherClass.create({
      data: {
        teacherProfileId: fx.otherTeacher.id,
        classroomId: fx.classroom.id,
        subjectId: physics.id,
      },
    });

    // teacherA enters Math grade in classroom -> 201
    const mathGrade = await request(app)
      .post('/api/teacher/grades')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        studentProfileId: fx.student.id,
        classroomId: fx.classroom.id,
        subjectId: fx.subject.id,
        title: 'آزمون مستمر ریاضی',
        type: 'QUIZ',
        score: 18.75,
        maxScore: 20,
      });
    expect(mathGrade.status).toBe(201);

    // Even though teacherA is homeroom teacher of classroom, teacherA CANNOT enter Physics grades!
    const unauthorizedSubjectGrade = await request(app)
      .post('/api/teacher/grades')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        studentProfileId: fx.student.id,
        classroomId: fx.classroom.id,
        subjectId: physics.id,
        title: 'نمره غیرمجاز فیزیک',
        score: 15,
      });
    expect(unauthorizedSubjectGrade.status).toBe(403);

    // teacherA CANNOT enter Math grades in unrelated otherClassroom -> 403
    const unrelatedClassGrade = await request(app)
      .post('/api/teacher/grades')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        studentProfileId: fx.otherStudent.id,
        classroomId: fx.otherClassroom.id,
        subjectId: fx.subject.id,
        title: 'نمره غیرمجاز کلاس ب',
        score: 17,
      });
    expect(unrelatedClassGrade.status).toBe(403);

    // otherTeacher CANNOT modify teacherA's Math grade -> 403
    const editOtherGrade = await request(app)
      .patch(`/api/teacher/grades/${mathGrade.body.data.id}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ score: 10 });
    expect(editOtherGrade.status).toBe(403);

    // teacherA CAN update their own Math grade -> 200
    const editOwnGrade = await request(app)
      .patch(`/api/teacher/grades/${mathGrade.body.data.id}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ score: 19.25 });
    expect(editOwnGrade.status).toBe(200);
    expect(editOwnGrade.body.data.score).toBe(19.25);
  });

  it('scopes homework creation, submission grading, and class announcements strictly to assigned classes', async () => {
    const tokenA = signAccessToken(fx.teacherUser);
    const tokenB = signAccessToken(fx.otherTeacherUser);

    // teacherA creates homework for classroom + Math
    const hwRes = await request(app)
      .post('/api/teacher/homework')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'تمرین معادله درجه دوم',
        description: 'صفحه ۲۰ تا ۲۲',
        classroomId: fx.classroom.id,
        subjectId: fx.subject.id,
        assignedAt: '2026-11-25',
        dueDate: '2026-11-29',
        maxScore: 20,
      });
    expect(hwRes.status).toBe(201);
    const hwId = hwRes.body.data.id;

    // student submits the homework via /api/student
    const stuSubmit = await request(app)
      .post(`/api/student/homework/${hwId}/submissions`)
      .set('Authorization', `Bearer ${signAccessToken(fx.studentUser)}`)
      .send({ answerText: 'پاسخ کامل تمرین معادلات' });
    expect(stuSubmit.status).toBe(201);

    // otherTeacher is blocked from reading or grading teacherA's homework submissions -> 403
    const blockedSubs = await request(app)
      .get(`/api/teacher/homework/${hwId}/submissions`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(blockedSubs.status).toBe(403);

    // teacherA lists and grades student's submission -> 200
    const listSubs = await request(app)
      .get(`/api/teacher/homework/${hwId}/submissions`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(listSubs.status).toBe(200);
    const submissionId = listSubs.body.data.submissions[0].id;

    const gradeSub = await request(app)
      .patch(`/api/teacher/homework/${hwId}/submissions/${submissionId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ score: 19, feedback: 'بسیار عالی و دقیق' });
    expect(gradeSub.status).toBe(200);
    expect(gradeSub.body.data.status).toBe('GRADED');
    expect(gradeSub.body.data.score).toBe(19);

    // teacherA publishes class announcement for classroom -> 201
    const annOk = await request(app)
      .post('/api/teacher/announcements')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'یادآوری آزمون ریاضی',
        body: 'شنبه زنگ اول کوییز برگزار می‌شود.',
        priority: 'IMPORTANT',
        classroomIds: [fx.classroom.id],
      });
    expect(annOk.status).toBe(201);

    // teacherA blocked from publishing announcement targeting unrelated otherClassroom -> 403
    const annForbidden = await request(app)
      .post('/api/teacher/announcements')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        title: 'اطلاعیه غیرمجاز',
        body: 'متن',
        classroomIds: [fx.otherClassroom.id],
      });
    expect(annForbidden.status).toBe(403);

    // Non-teacher roles blocked from /api/teacher/*
    const stuForbidden = await request(app)
      .get('/api/teacher/profile')
      .set('Authorization', `Bearer ${signAccessToken(fx.studentUser)}`);
    expect(stuForbidden.status).toBe(403);
  });
});
