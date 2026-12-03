/**
 * Extra fixtures for the Task 03 (student/parent/messages) test suites.
 *
 * Builds on top of the shared `createFixtures()` (tests/helpers/db.js, owned
 * by TASK 01) instead of modifying it, and adds the records needed to
 * exercise schedules, grades, attendance, homework, announcements, payments
 * and a second linked child (for the "switch between children" scenarios).
 */
import { createFixtures, prisma } from '../helpers/db.js';

export async function createSchoolFixtures() {
  const base = await createFixtures();

  await prisma.user.updateMany({ data: { mustChangePassword: false } });

  const schedule = await prisma.schedule.create({
    data: {
      classroomId: base.classroom.id,
      subjectId: base.subject.id,
      teacherProfileId: base.teacher.id,
      dayOfWeek: 0,
      period: 1,
      startsAt: '08:00',
      endsAt: '08:45',
      room: '101',
    },
  });

  const grade = await prisma.grade.create({
    data: {
      studentProfileId: base.student.id,
      classroomId: base.classroom.id,
      subjectId: base.subject.id,
      teacherProfileId: base.teacher.id,
      title: 'آزمون میان‌ترم',
      type: 'MIDTERM',
      score: 18,
      maxScore: 20,
      coefficient: 2,
      recordedAt: new Date('2025-11-10T00:00:00.000Z'),
    },
  });

  const otherGrade = await prisma.grade.create({
    data: {
      studentProfileId: base.otherStudent.id,
      classroomId: base.otherClassroom.id,
      subjectId: base.subject.id,
      teacherProfileId: base.teacher.id,
      title: 'آزمون دیگر دانش‌آموز',
      type: 'QUIZ',
      score: 10,
      maxScore: 20,
      coefficient: 1,
      recordedAt: new Date('2025-11-11T00:00:00.000Z'),
    },
  });

  const attendancePresent = await prisma.attendance.create({
    data: {
      studentProfileId: base.student.id,
      classroomId: base.classroom.id,
      attendanceDate: new Date('2025-11-15T00:00:00.000Z'),
      status: 'PRESENT',
    },
  });
  const attendanceAbsent = await prisma.attendance.create({
    data: {
      studentProfileId: base.student.id,
      classroomId: base.classroom.id,
      attendanceDate: new Date('2025-11-16T00:00:00.000Z'),
      status: 'ABSENT',
    },
  });

  const futureHomework = await prisma.homework.create({
    data: {
      title: 'تمرین جبر',
      description: 'مسائل صفحه ۴۰ تا ۴۵ را حل کنید.',
      classroomId: base.classroom.id,
      subjectId: base.subject.id,
      teacherProfileId: base.teacher.id,
      assignedAt: new Date('2025-11-01T00:00:00.000Z'),
      dueDate: new Date('2999-01-01T00:00:00.000Z'),
      maxScore: 20,
    },
  });
  const otherClassHomework = await prisma.homework.create({
    data: {
      title: 'تمرین کلاس دیگر',
      description: 'برای کلاس دیگر.',
      classroomId: base.otherClassroom.id,
      subjectId: base.subject.id,
      teacherProfileId: base.teacher.id,
      assignedAt: new Date('2025-11-01T00:00:00.000Z'),
      dueDate: new Date('2999-01-01T00:00:00.000Z'),
      maxScore: 20,
    },
  });

  const studentsAnnouncement = await prisma.announcement.create({
    data: {
      title: 'اطلاعیه دانش‌آموزان',
      body: 'متن اطلاعیه دانش‌آموزان',
      authorUserId: base.manager.id,
      audiences: { create: [{ audience: 'STUDENTS' }] },
    },
  });
  const parentsAnnouncement = await prisma.announcement.create({
    data: {
      title: 'اطلاعیه اولیا',
      body: 'متن اطلاعیه اولیا',
      authorUserId: base.manager.id,
      audiences: { create: [{ audience: 'PARENTS' }] },
    },
  });
  const teachersOnlyAnnouncement = await prisma.announcement.create({
    data: {
      title: 'اطلاعیه معلمان',
      body: 'متن اطلاعیه معلمان',
      authorUserId: base.manager.id,
      audiences: { create: [{ audience: 'TEACHERS' }] },
    },
  });

  const payment = await prisma.payment.create({
    data: {
      studentProfileId: base.student.id,
      title: 'شهریه نوبت اول',
      amount: 1_000_000,
      dueDate: new Date('2025-11-01T00:00:00.000Z'),
      status: 'PENDING',
      academicYear: '۱۴۰۴-۱۴۰۵',
    },
  });

  // A second child for the same parent, in the other classroom, so the
  // "switch between linked children" scenarios have something to switch to.
  await prisma.parentStudent.create({
    data: {
      parentProfileId: (await prisma.parentProfile.findUnique({ where: { userId: base.parentUser.id } })).id,
      studentProfileId: base.otherStudent.id,
      relation: 'MOTHER',
      isPrimary: false,
    },
  });

  return {
    ...base,
    schedule,
    grade,
    otherGrade,
    attendancePresent,
    attendanceAbsent,
    futureHomework,
    otherClassHomework,
    studentsAnnouncement,
    parentsAnnouncement,
    teachersOnlyAnnouncement,
    payment,
  };
}

export { prisma };
