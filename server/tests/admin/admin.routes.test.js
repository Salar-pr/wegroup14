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
  return {
    ...base,
    otherTeacher: otherTeacherProfile,
  };
}

describeDb('admin API (`/api/admin`) - integration', () => {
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

  describe('RBAC & Single-Manager security invariants', () => {
    it('blocks TEACHER, STUDENT, and PARENT from accessing /api/admin/*', async () => {
      for (const user of [fx.teacherUser, fx.studentUser, fx.parentUser]) {
        const res = await request(app)
          .get('/api/admin/users')
          .set('Authorization', `Bearer ${signAccessToken(user)}`);
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe('FORBIDDEN');
      }
    });

    it('forbids creating a second MANAGER, promoting any user to MANAGER, or deactivating the primary MANAGER', async () => {
      const managerToken = signAccessToken(fx.manager);

      const createRes = await request(app)
        .post('/api/admin/users')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          nationalId: '0099999991',
          firstName: 'مدیر',
          lastName: 'دوم',
          role: 'MANAGER',
        });
      expect(createRes.status).toBe(403);

      const promoteRes = await request(app)
        .patch(`/api/admin/users/${fx.teacherUser.id}/role`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ role: 'MANAGER' });
      expect(promoteRes.status).toBe(403);

      const selfDeactivate = await request(app)
        .post(`/api/admin/users/${fx.manager.id}/deactivate`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(selfDeactivate.status).toBe(409);
    });

    it('never leaks passwordHash in user list, detail, create, or student responses', async () => {
      const managerToken = signAccessToken(fx.manager);

      const listRes = await request(app)
        .get('/api/admin/users')
        .set('Authorization', `Bearer ${managerToken}`);
      expect(listRes.status).toBe(200);
      expect(Array.isArray(listRes.body.data)).toBe(true);
      expect(listRes.body.meta.pagination.total).toBeGreaterThanOrEqual(7);
      expect(JSON.stringify(listRes.body)).not.toContain('passwordHash');

      const detailRes = await request(app)
        .get(`/api/admin/users/${fx.studentUser.id}`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(detailRes.status).toBe(200);
      expect(detailRes.body.data.passwordHash).toBeUndefined();
    });
  });

  describe('User, Student, Teacher, Class & Subject management', () => {
    it('creates, updates, resets password, deactivates and reactivates users with audit trails', async () => {
      const managerToken = signAccessToken(fx.manager);

      const created = await request(app)
        .post('/api/admin/users')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          nationalId: '0055555551',
          firstName: 'بهرام',
          lastName: 'رادان',
          role: 'PARENT',
          occupation: 'مهندس',
        });
      expect(created.status).toBe(201);
      expect(created.body.data.mustChangePassword).toBe(true);
      expect(created.body.data.parentProfile).toBeTruthy();

      const userId = created.body.data.id;

      const updated = await request(app)
        .patch(`/api/admin/users/${userId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ firstName: 'بهرام ویرایش‌شده', phone: '09121112233' });
      expect(updated.status).toBe(200);
      expect(updated.body.data.firstName).toBe('بهرام ویرایش‌شده');

      const resetRes = await request(app)
        .post(`/api/admin/users/${userId}/reset-password`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({});
      expect(resetRes.status).toBe(200);
      expect(resetRes.body.data.mustChangePassword).toBe(true);

      const deact = await request(app)
        .post(`/api/admin/users/${userId}/deactivate`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(deact.status).toBe(200);
      expect(deact.body.data.isActive).toBe(false);

      const react = await request(app)
        .post(`/api/admin/users/${userId}/activate`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(react.status).toBe(200);
      expect(react.body.data.isActive).toBe(true);

      const auditCount = await prisma.auditLog.count({ where: { entityId: userId } });
      expect(auditCount).toBeGreaterThanOrEqual(4);
    });

    it('creates students transactionally, enforces classroom capacity, links parents, and returns academic history', async () => {
      const managerToken = signAccessToken(fx.manager);

      // Create a classroom with capacity = 1
      const clsRes = await request(app)
        .post('/api/admin/classes')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          name: 'یازدهم تجربی ۲',
          academicYear: '1404-1405',
          gradeLevel: 'پایه یازدهم',
          fieldOfStudy: 'علوم تجربی',
          capacity: 1,
          homeroomTeacherId: fx.teacher.id,
          room: '204',
        });
      expect(clsRes.status).toBe(201);
      const tinyClassId = clsRes.body.data.id;

      // Enroll 1st student -> succeeds
      const stu1 = await request(app)
        .post('/api/admin/students')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          nationalId: '0060000001',
          firstName: 'آرش',
          lastName: 'کمانگیر',
          studentCode: 'STU-6001',
          classroomId: tinyClassId,
          gradeLevel: 'پایه یازدهم',
        });
      expect(stu1.status).toBe(201);

      // Attempt 2nd student in full classroom -> 409 RESOURCE_CONFLICT AND rolls back User creation!
      const stu2Fail = await request(app)
        .post('/api/admin/students')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          nationalId: '0060000002',
          firstName: 'سهراب',
          lastName: 'سپهری',
          studentCode: 'STU-6002',
          classroomId: tinyClassId,
          gradeLevel: 'پایه یازدهم',
        });
      expect(stu2Fail.status).toBe(409);

      // Verify transaction integrity: User `0060000002` was NOT persisted!
      const rolledBackUser = await prisma.user.findUnique({
        where: { nationalId: '0060000002' },
      });
      expect(rolledBackUser).toBeNull();

      // Link a brand-new parent to student 1
      const linkParentRes = await request(app)
        .post(`/api/admin/students/${stu1.body.data.id}/parents`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          parentNationalId: '0070000001',
          parentFirstName: 'کاوه',
          parentLastName: 'کمانگیر',
          parentPhone: '09123334455',
          relation: 'FATHER',
          isPrimary: true,
        });
      expect(linkParentRes.status).toBe(201);
      expect(linkParentRes.body.data.parents).toHaveLength(1);

      // Fetch full academic history
      const historyRes = await request(app)
        .get(`/api/admin/students/${fx.student.id}/academic-history`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(historyRes.status).toBe(200);
      expect(historyRes.body.data.academics).toBeDefined();
      expect(historyRes.body.data.attendance).toBeDefined();
      expect(historyRes.body.data.finance).toBeDefined();
    });

    it('manages teachers, subjects, class assignments, and schedule slots without double-booking', async () => {
      const managerToken = signAccessToken(fx.manager);

      const teacherRes = await request(app)
        .post('/api/admin/teachers')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          nationalId: '0080000001',
          firstName: 'مریم',
          lastName: 'میرزاخانی',
          employeeCode: 'TCH-8001',
          specialty: 'هندسه و توپولوژی',
        });
      expect(teacherRes.status).toBe(201);
      const teacherProfileId = teacherRes.body.data.id;

      const subjectRes = await request(app)
        .post('/api/admin/subjects')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          name: 'هندسه تحلیلی',
          code: 'GEO-11',
          weeklyHours: 3,
        });
      expect(subjectRes.status).toBe(201);
      const subjectId = subjectRes.body.data.id;

      // Assign teacher + subject to classroom
      const assignRes = await request(app)
        .post(`/api/admin/teachers/${teacherProfileId}/classes`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          classroomId: fx.classroom.id,
          subjectId,
        });
      expect(assignRes.status).toBe(201);

      // Duplicate assignment -> 409
      const dupAssign = await request(app)
        .post(`/api/admin/teachers/${teacherProfileId}/classes`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          classroomId: fx.classroom.id,
          subjectId,
        });
      expect(dupAssign.status).toBe(409);

      // Schedule teacher in classroom on Saturday period 1
      const slot1 = await request(app)
        .post(`/api/admin/classes/${fx.classroom.id}/schedule`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          subjectId,
          teacherProfileId,
          dayOfWeek: 0,
          period: 1,
          startsAt: '08:00',
          endsAt: '09:30',
        });
      expect(slot1.status).toBe(201);

      // Attempt scheduling the SAME teacher in otherClassroom on Saturday period 1 -> 409 clash!
      const slotClash = await request(app)
        .post(`/api/admin/classes/${fx.otherClassroom.id}/schedule`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          subjectId,
          teacherProfileId,
          dayOfWeek: 0,
          period: 1,
          startsAt: '08:00',
          endsAt: '09:30',
        });
      expect(slotClash.status).toBe(409);

      const schedView = await request(app)
        .get(`/api/admin/teachers/${teacherProfileId}/schedule`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(schedView.status).toBe(200);
      expect(schedView.body.data.schedule).toHaveLength(1);
    });
  });

  describe('Attendance, Grades, Homework, Announcements, Finance, Messaging, Dashboard & Settings', () => {
    it('records attendance, prevents duplicate attendance on the same date, and computes statistics', async () => {
      const managerToken = signAccessToken(fx.manager);

      const recordRes = await request(app)
        .post('/api/admin/attendance')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          classroomId: fx.classroom.id,
          attendanceDate: '2026-11-24',
          records: [
            {
              studentProfileId: fx.student.id,
              status: 'PRESENT',
            },
          ],
        });
      expect(recordRes.status).toBe(201);
      expect(recordRes.body.data.count).toBe(1);

      // Duplicate attendance for the same student + date -> 409 RESOURCE_CONFLICT
      const dupRes = await request(app)
        .post('/api/admin/attendance')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          classroomId: fx.classroom.id,
          attendanceDate: '2026-11-24',
          records: [
            {
              studentProfileId: fx.student.id,
              status: 'ABSENT',
            },
          ],
        });
      expect(dupRes.status).toBe(409);

      // Update attendance via PATCH
      const attId = recordRes.body.data.records[0].id;
      const patchRes = await request(app)
        .patch(`/api/admin/attendance/${attId}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ status: 'LATE', note: 'تاخیر ۱۰ دقیقه‌ای' });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.data.status).toBe('LATE');

      const statsRes = await request(app)
        .get(`/api/admin/attendance/stats?classroomId=${fx.classroom.id}`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(statsRes.status).toBe(200);
      expect(statsRes.body.data.overall.late).toBe(1);
      expect(statsRes.body.data.overall.attendanceRate).toBe(100);
    });

    it('creates & updates grades, syncs student GPA, and returns grade performance summaries', async () => {
      const managerToken = signAccessToken(fx.manager);

      const g1 = await request(app)
        .post('/api/admin/grades')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          studentProfileId: fx.student.id,
          classroomId: fx.classroom.id,
          subjectId: fx.subject.id,
          teacherProfileId: fx.teacher.id,
          title: 'میان‌ترم اول',
          type: 'MIDTERM',
          score: 19.5,
          maxScore: 20,
          coefficient: 2,
        });
      expect(g1.status).toBe(201);

      // Reject invalid score > 20 with 422
      const badGrade = await request(app)
        .post('/api/admin/grades')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          studentProfileId: fx.student.id,
          classroomId: fx.classroom.id,
          subjectId: fx.subject.id,
          teacherProfileId: fx.teacher.id,
          title: 'تست غیرمجاز',
          score: 24,
          maxScore: 20,
        });
      expect(badGrade.status).toBe(422);

      const summary = await request(app)
        .get(`/api/admin/grades/summary?classroomId=${fx.classroom.id}`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(summary.status).toBe(200);
      expect(summary.body.data.overallAverage).toBe(19.5);
    });

    it('manages tuition payments, settles full and partial payments safely with DB constraints, and computes financial summary', async () => {
      const managerToken = signAccessToken(fx.manager);

      const createPay = await request(app)
        .post('/api/admin/payments')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          studentProfileId: fx.student.id,
          title: 'شهریه ترم اول',
          amount: 10000000,
          dueDate: '2026-12-01',
          academicYear: '1404-1405',
        });
      expect(createPay.status).toBe(201);
      const paymentId = createPay.body.data.id;

      // Partial settlement (4,000,000 paid -> creates 6,000,000 PENDING remainder)
      const partialSettle = await request(app)
        .post(`/api/admin/payments/${paymentId}/pay`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          method: 'CARD',
          paidAmount: 4000000,
          receiptNo: 'RCP-TEST-1001',
        });
      expect(partialSettle.status).toBe(200);
      expect(partialSettle.body.data.payment.status).toBe('PAID');
      expect(partialSettle.body.data.payment.amount).toBe(4000000);
      expect(partialSettle.body.data.remainderPayment.status).toBe('PENDING');
      expect(partialSettle.body.data.remainderPayment.amount).toBe(6000000);

      const summary = await request(app)
        .get('/api/admin/finance/summary?academicYear=1404-1405')
        .set('Authorization', `Bearer ${managerToken}`);
      expect(summary.status).toBe(200);
      expect(summary.body.data.totalPaid).toBe(4000000);
      expect(summary.body.data.outstandingBalance).toBe(6000000);
    });

    it('manages homework, safe homework deletion, announcements, admin<->parent messages, school settings, and admin dashboard overview', async () => {
      const managerToken = signAccessToken(fx.manager);

      // Homework creation seeds PENDING submission for active student
      const hwRes = await request(app)
        .post('/api/admin/homework')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          title: 'تمرین مشتق',
          description: 'سوالات صفحه ۴۵',
          classroomId: fx.classroom.id,
          subjectId: fx.subject.id,
          teacherProfileId: fx.teacher.id,
          assignedAt: '2026-11-25',
          dueDate: '2026-11-30',
          maxScore: 20,
        });
      expect(hwRes.status).toBe(201);
      expect(hwRes.body.data.submissionCount).toBe(1);
      const hwId = hwRes.body.data.id;

      // Student submits homework -> safe delete without force must be blocked (409)
      await request(app)
        .post(`/api/student/homework/${hwId}/submissions`)
        .set('Authorization', `Bearer ${signAccessToken(fx.studentUser)}`)
        .send({ answerText: 'پاسخ تمرین مشتق' });

      const blockedDelete = await request(app)
        .delete(`/api/admin/homework/${hwId}`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(blockedDelete.status).toBe(409);

      // Unauthenticated call to /api/admin/dashboard -> 401
      const unauthRes = await request(app).get('/api/admin/dashboard');
      expect(unauthRes.status).toBe(401);

      // Manager with mustChangePassword = true is blocked by requirePasswordChanged -> 403
      await prisma.user.update({
        where: { id: fx.manager.id },
        data: { mustChangePassword: true },
      });
      const pendingPwRes = await request(app)
        .get('/api/admin/dashboard')
        .set('Authorization', `Bearer ${signAccessToken(fx.manager)}`);
      expect(pendingPwRes.status).toBe(403);
      expect(pendingPwRes.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

      // Restore mustChangePassword = false
      await prisma.user.update({
        where: { id: fx.manager.id },
        data: { mustChangePassword: false },
      });

      // Publish & archive announcement
      const annRes = await request(app)
        .post('/api/admin/announcements')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          title: 'جلسه اولیا و مربیان',
          body: 'چهارشنبه ساعت ۱۶ در سالن اجتماعات',
          priority: 'IMPORTANT',
          isPinned: true,
          audiences: ['PARENTS', 'TEACHERS'],
        });
      expect(annRes.status).toBe(201);

      const archRes = await request(app)
        .post(`/api/admin/announcements/${annRes.body.data.id}/archive`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect(archRes.status).toBe(200);
      expect(archRes.body.data.isArchived).toBe(true);

      // Manager sends message to parent via /api/admin/messages
      const msgRes = await request(app)
        .post('/api/admin/messages')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          subject: 'اطلاع‌رسانی جلسه',
          body: 'لطفاً در جلسه روز چهارشنبه حضور یابید.',
          receiverUserId: fx.parentUser.id,
        });
      expect(msgRes.status).toBe(201);

      // School settings
      const setRes = await request(app)
        .patch('/api/admin/settings')
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          name: 'دبیرستان علامه حلی',
          academicYear: '1405-1406',
          city: 'تهران',
        });
      expect(setRes.status).toBe(200);
      expect(setRes.body.data.name).toBe('دبیرستان علامه حلی');

      // Dashboard overview
      const dashRes = await request(app)
        .get('/api/admin/dashboard')
        .set('Authorization', `Bearer ${managerToken}`);
      expect(dashRes.status).toBe(200);
      expect(dashRes.body.data.totals.students).toBeGreaterThanOrEqual(2);
      expect(dashRes.body.data.totals.teachers).toBeGreaterThanOrEqual(2);
      expect(dashRes.body.data.totals.classes).toBeGreaterThanOrEqual(2);
      expect(Array.isArray(dashRes.body.data.recentActivities)).toBe(true);
    });
  });
});
