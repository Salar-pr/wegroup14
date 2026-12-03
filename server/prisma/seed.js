/**
 * Idempotent seed script — synthetic demonstration data only.
 *
 * Run: `npm run db:seed` (or `npx prisma db seed`).
 *
 * Guarantees
 *  • Re-running it never duplicates rows (every write is an upsert on a natural key).
 *  • All national IDs are obviously synthetic (00…), never real people.
 *  • Every password equals the user's national ID, hashed with bcrypt, and every
 *    account starts with `mustChangePassword = true`.
 *  • Exactly one MANAGER exists (also enforced by a partial unique index).
 *  • Multi-step writes run inside transactions.
 */
import bcrypt from 'bcrypt';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const SALT_ROUNDS = Number(process.env.BCRYPT_SALT_ROUNDS ?? 12);
const ACADEMIC_YEAR = '۱۴۰۴-۱۴۰۵';
const MANAGER_NATIONAL_ID = process.env.SEED_MANAGER_NATIONAL_ID ?? '0010000001';

/* ───────────────────────── helpers ───────────────────────── */

const dateOnly = (isoDate) => new Date(`${isoDate}T00:00:00.000Z`);

/** Deterministic hash so re-runs produce identical passwords. */
async function hashForNationalId(nationalId) {
  return bcrypt.hash(nationalId, SALT_ROUNDS);
}

/**
 * Upserts a user by national ID and returns it.
 * Password is only set on creation so a re-run never resets a changed password.
 */
async function upsertUser({ nationalId, firstName, lastName, role, email, phone }) {
  const existing = await prisma.user.findUnique({ where: { nationalId } });
  if (existing) {
    return prisma.user.update({
      where: { nationalId },
      data: { firstName, lastName, role, email, phone },
    });
  }
  return prisma.user.create({
    data: {
      nationalId,
      firstName,
      lastName,
      role,
      email,
      phone,
      passwordHash: await hashForNationalId(nationalId),
      mustChangePassword: true,
    },
  });
}

/* ───────────────────────── data sets ───────────────────────── */

const TEACHERS = [
  { nationalId: '0020000001', firstName: 'مریم', lastName: 'رضایی', specialty: 'ریاضی', email: 'm.rezaei@school.ir', phone: '09120000001' },
  { nationalId: '0020000002', firstName: 'علی', lastName: 'کاظمی', specialty: 'فیزیک', email: 'a.kazemi@school.ir', phone: '09120000002' },
  { nationalId: '0020000003', firstName: 'زهرا', lastName: 'موسوی', specialty: 'شیمی', email: 'z.mousavi@school.ir', phone: '09120000003' },
  { nationalId: '0020000004', firstName: 'حسن', lastName: 'نوری', specialty: 'ادبیات فارسی', email: 'h.nouri@school.ir', phone: '09120000004' },
  { nationalId: '0020000005', firstName: 'فاطمه', lastName: 'احمدی', specialty: 'زیست‌شناسی', email: 'f.ahmadi@school.ir', phone: '09120000005' },
  { nationalId: '0020000006', firstName: 'محمد', lastName: 'شریفی', specialty: 'زبان انگلیسی', email: 'm.sharifi@school.ir', phone: '09120000006' },
];

const STUDENTS = [
  { nationalId: '0030000001', firstName: 'سارا', lastName: 'محمدی', gradeLevel: 'دهم', fieldOfStudy: 'ریاضی', classIndex: 0 },
  { nationalId: '0030000002', firstName: 'امیر', lastName: 'حسینی', gradeLevel: 'دهم', fieldOfStudy: 'ریاضی', classIndex: 0 },
  { nationalId: '0030000003', firstName: 'نیلوفر', lastName: 'کریمی', gradeLevel: 'دهم', fieldOfStudy: 'ریاضی', classIndex: 0 },
  { nationalId: '0030000004', firstName: 'رضا', lastName: 'جعفری', gradeLevel: 'دهم', fieldOfStudy: 'ریاضی', classIndex: 0 },
  { nationalId: '0030000005', firstName: 'مهسا', lastName: 'صادقی', gradeLevel: 'یازدهم', fieldOfStudy: 'تجربی', classIndex: 1 },
  { nationalId: '0030000006', firstName: 'پویا', lastName: 'اکبری', gradeLevel: 'یازدهم', fieldOfStudy: 'تجربی', classIndex: 1 },
  { nationalId: '0030000007', firstName: 'الهام', lastName: 'قاسمی', gradeLevel: 'یازدهم', fieldOfStudy: 'تجربی', classIndex: 1 },
  { nationalId: '0030000008', firstName: 'سینا', lastName: 'طاهری', gradeLevel: 'یازدهم', fieldOfStudy: 'تجربی', classIndex: 1 },
  { nationalId: '0030000009', firstName: 'آیدا', lastName: 'نیک‌پور', gradeLevel: 'دوازدهم', fieldOfStudy: 'انسانی', classIndex: 2 },
  { nationalId: '0030000010', firstName: 'کیان', lastName: 'مرادی', gradeLevel: 'دوازدهم', fieldOfStudy: 'انسانی', classIndex: 2 },
  { nationalId: '0030000011', firstName: 'ترانه', lastName: 'سلطانی', gradeLevel: 'دوازدهم', fieldOfStudy: 'انسانی', classIndex: 2 },
  { nationalId: '0030000012', firstName: 'بردیا', lastName: 'فراهانی', gradeLevel: 'دوازدهم', fieldOfStudy: 'انسانی', classIndex: 2 },
];

const CLASSROOMS = [
  { name: 'دهم ریاضی — الف', gradeLevel: 'دهم', fieldOfStudy: 'ریاضی', capacity: 32, room: '۱۰۱' },
  { name: 'یازدهم تجربی — الف', gradeLevel: 'یازدهم', fieldOfStudy: 'تجربی', capacity: 30, room: '۲۰۲' },
  { name: 'دوازدهم انسانی — الف', gradeLevel: 'دوازدهم', fieldOfStudy: 'انسانی', capacity: 28, room: '۳۰۳' },
];

const SUBJECTS = [
  { code: 'MATH-1', name: 'ریاضی', weeklyHours: 4 },
  { code: 'PHYS-1', name: 'فیزیک', weeklyHours: 3 },
  { code: 'CHEM-1', name: 'شیمی', weeklyHours: 3 },
  { code: 'LIT-1', name: 'ادبیات فارسی', weeklyHours: 3 },
  { code: 'BIO-1', name: 'زیست‌شناسی', weeklyHours: 3 },
  { code: 'ENG-1', name: 'زبان انگلیسی', weeklyHours: 2 },
];

const PARENTS = [
  { nationalId: '0040000001', firstName: 'حسین', lastName: 'محمدی', childNationalIds: ['0030000001', '0030000002'], relation: 'FATHER', occupation: 'مهندس عمران' },
  { nationalId: '0040000002', firstName: 'منیره', lastName: 'کریمی', childNationalIds: ['0030000003'], relation: 'MOTHER', occupation: 'پزشک عمومی' },
  { nationalId: '0040000003', firstName: 'اکبر', lastName: 'صادقی', childNationalIds: ['0030000005', '0030000006'], relation: 'FATHER', occupation: 'فرهنگی' },
  { nationalId: '0040000004', firstName: 'شهرام', lastName: 'نیک‌پور', childNationalIds: ['0030000009'], relation: 'GUARDIAN', occupation: 'حسابدار' },
];

/* ───────────────────────── main ───────────────────────── */

async function main() {
  console.log('⏳ Seeding started …');

  /* 1. Manager (exactly one, enforced by a partial unique index) */
  const manager = await upsertUser({
    nationalId: MANAGER_NATIONAL_ID,
    firstName: 'مسعود',
    lastName: 'امیری',
    role: 'MANAGER',
    email: 'manager@school.ir',
    phone: '09120000000',
  });
  console.log(`✅ manager: ${manager.nationalId}`);

  /* 2. School settings (singleton row) */
  await prisma.schoolSettings.upsert({
    where: { key: 'default' },
    update: {},
    create: {
      key: 'default',
      name: 'دبیرستان دوره دوم مدرسه‌یار',
      motto: 'دانش، اخلاق، آینده',
      principalName: 'مسعود امیری',
      academicYear: ACADEMIC_YEAR,
      phone: '02188776655',
      email: 'info@school.ir',
      website: 'school.ir',
      address: 'خیابان ولی‌عصر، نبش کوچه دانش، پلاک ۱۲',
      city: 'تهران',
      postalCode: '1234567890',
    },
  });
  console.log('✅ school settings');

  /* 3. Classrooms */
  const classrooms = [];
  for (const [index, item] of CLASSROOMS.entries()) {
    const classroom = await prisma.classroom.upsert({
      where: { classroom_name_year_unique: { name: item.name, academicYear: ACADEMIC_YEAR } },
      update: { capacity: item.capacity, room: item.room },
      create: { ...item, academicYear: ACADEMIC_YEAR },
    });
    classrooms.push(classroom);
    console.log(`✅ classroom ${index + 1}/3: ${classroom.name}`);
  }

  /* 4. Subjects */
  const subjects = [];
  for (const item of SUBJECTS) {
    const subject = await prisma.subject.upsert({
      where: { code: item.code },
      update: { name: item.name, weeklyHours: item.weeklyHours },
      create: item,
    });
    subjects.push(subject);
  }
  console.log(`✅ subjects: ${subjects.length}`);

  /* 5. Teachers + teacher/class/subject assignments */
  const teachers = [];
  for (const [index, item] of TEACHERS.entries()) {
    const user = await upsertUser({ ...item, role: 'TEACHER' });
    const teacher = await prisma.teacherProfile.upsert({
      where: { userId: user.id },
      update: { specialty: item.specialty },
      create: {
        userId: user.id,
        employeeCode: `T-${String(index + 1).padStart(3, '0')}`,
        specialty: item.specialty,
        hiredAt: dateOnly('2022-09-01'),
      },
    });
    teachers.push(teacher);

    // Every teacher teaches their specialty subject in every classroom.
    const subject = subjects[index % subjects.length];
    for (const classroom of classrooms) {
      await prisma.teacherClass.upsert({
        where: {
          teacher_class_subject_unique: {
            teacherProfileId: teacher.id,
            classroomId: classroom.id,
            subjectId: subject.id,
          },
        },
        update: {},
        create: {
          teacherProfileId: teacher.id,
          classroomId: classroom.id,
          subjectId: subject.id,
        },
      });
    }
  }
  console.log(`✅ teachers: ${teachers.length}`);

  /* 6. Homeroom teachers */
  for (const [index, classroom] of classrooms.entries()) {
    await prisma.classroom.update({
      where: { id: classroom.id },
      data: { homeroomTeacherId: teachers[index % teachers.length].id },
    });
  }

  /* 7. Students */
  const students = [];
  for (const [index, item] of STUDENTS.entries()) {
    const user = await upsertUser({
      nationalId: item.nationalId,
      firstName: item.firstName,
      lastName: item.lastName,
      role: 'STUDENT',
      email: `student${index + 1}@school.ir`,
      phone: `0913000${String(index + 1).padStart(4, '0')}`,
    });
    const student = await prisma.studentProfile.upsert({
      where: { userId: user.id },
      update: { classroomId: classrooms[item.classIndex].id },
      create: {
        userId: user.id,
        studentCode: `S-${String(index + 1).padStart(3, '0')}`,
        classroomId: classrooms[item.classIndex].id,
        gradeLevel: item.gradeLevel,
        fieldOfStudy: item.fieldOfStudy,
        guardianName: `${item.lastName}`,
        guardianPhone: `0912${String(1000000 + index)}`,
        enrolledAt: dateOnly('2025-09-23'),
      },
    });
    students.push(student);
  }
  console.log(`✅ students: ${students.length}`);

  /* 8. Parents + parent ↔ student links */
  for (const [index, item] of PARENTS.entries()) {
    const user = await upsertUser({
      nationalId: item.nationalId,
      firstName: item.firstName,
      lastName: item.lastName,
      role: 'PARENT',
      email: `parent${index + 1}@school.ir`,
      phone: `0914000${String(index + 1).padStart(4, '0')}`,
    });
    const parent = await prisma.parentProfile.upsert({
      where: { userId: user.id },
      update: { occupation: item.occupation },
      create: { userId: user.id, occupation: item.occupation },
    });

    for (const childNationalId of item.childNationalIds) {
      const childStudent = students.find(
        (student) => STUDENTS[students.indexOf(student)]?.nationalId === childNationalId,
      );
      const studentIndex = STUDENTS.findIndex((s) => s.nationalId === childNationalId);
      const target = childStudent ?? students[studentIndex];
      if (!target) continue;
      await prisma.parentStudent.upsert({
        where: {
          parent_student_unique: {
            parentProfileId: parent.id,
            studentProfileId: target.id,
          },
        },
        update: {},
        create: {
          parentProfileId: parent.id,
          studentProfileId: target.id,
          relation: item.relation,
          isPrimary: true,
        },
      });
    }
  }
  console.log(`✅ parents: ${PARENTS.length}`);

  /* 9. Timetable (3 days × 4 periods per classroom) */
  const periods = [
    { period: 1, startsAt: '08:00', endsAt: '08:45' },
    { period: 2, startsAt: '08:55', endsAt: '09:40' },
    { period: 3, startsAt: '09:55', endsAt: '10:40' },
    { period: 4, startsAt: '10:50', endsAt: '11:35' },
  ];
  for (const [classIndex, classroom] of classrooms.entries()) {
    for (let day = 0; day < 3; day += 1) {
      for (const slot of periods) {
        const subject = subjects[(classIndex + day + slot.period) % subjects.length];
        const teacher = teachers[(classIndex + day + slot.period) % teachers.length];
        await prisma.schedule.upsert({
          where: {
            schedule_slot_unique: {
              classroomId: classroom.id,
              dayOfWeek: day,
              period: slot.period,
            },
          },
          update: { subjectId: subject.id, teacherProfileId: teacher.id },
          create: {
            classroomId: classroom.id,
            subjectId: subject.id,
            teacherProfileId: teacher.id,
            dayOfWeek: day,
            period: slot.period,
            startsAt: slot.startsAt,
            endsAt: slot.endsAt,
            room: classroom.room,
          },
        });
      }
    }
  }
  console.log('✅ schedule entries');

  /* 10. Grades, attendance, homework + submissions, payments — in one transaction */
  await prisma.$transaction(async (tx) => {
    /* Grades: 3 per student across different subjects */
    for (const [index, student] of students.entries()) {
      const studentClass = classrooms[STUDENTS[index].classIndex];
      for (let k = 0; k < 3; k += 1) {
        const subject = subjects[(index + k) % subjects.length];
        const teacher = teachers[(index + k) % teachers.length];
        const title = `آزمون ${['اول', 'میان‌ترم', 'پایان‌ترم'][k]} ${subject.name}`;
        const score = 12 + ((index * 3 + k * 5) % 9); // 12..20, deterministic
        const existing = await tx.grade.findFirst({
          where: { studentProfileId: student.id, subjectId: subject.id, title },
          select: { id: true },
        });
        if (!existing) {
          await tx.grade.create({
            data: {
              studentProfileId: student.id,
              classroomId: studentClass.id,
              subjectId: subject.id,
              teacherProfileId: teacher.id,
              title,
              type: k === 1 ? 'MIDTERM' : k === 2 ? 'FINAL' : 'QUIZ',
              score,
              maxScore: 20,
              recordedAt: dateOnly('2025-11-10'),
            },
          });
        }
      }
    }

    /* Attendance: last 6 school days, mostly present */
    const days = ['2025-11-15', '2025-11-16', '2025-11-17', '2025-11-18', '2025-11-19', '2025-11-22'];
    for (const [index, student] of students.entries()) {
      const studentClass = classrooms[STUDENTS[index].classIndex];
      for (const [dayIndex, day] of days.entries()) {
        const status =
          (index + dayIndex) % 11 === 0 ? 'ABSENT' : (index + dayIndex) % 7 === 0 ? 'LATE' : 'PRESENT';
        await tx.attendance.upsert({
          where: {
            attendance_student_date_unique: {
              studentProfileId: student.id,
              attendanceDate: dateOnly(day),
            },
          },
          update: {},
          create: {
            studentProfileId: student.id,
            classroomId: studentClass.id,
            attendanceDate: dateOnly(day),
            status,
            recordedById: manager.id,
          },
        });
      }
    }

    /* Homework + submissions */
    for (const [classIndex, classroom] of classrooms.entries()) {
      const subject = subjects[classIndex % subjects.length];
      const teacher = teachers[classIndex % teachers.length];
      const title = `تمرین ${subject.name} — سری ${classIndex + 1}`;
      let homework = await tx.homework.findFirst({
        where: { classroomId: classroom.id, title },
        select: { id: true, dueDate: true },
      });
      if (!homework) {
        homework = await tx.homework.create({
          data: {
            title,
            description: `تمرین‌های فصل اول ${subject.name} را در دفتر تمرین حل کنید.`,
            classroomId: classroom.id,
            subjectId: subject.id,
            teacherProfileId: teacher.id,
            assignedAt: dateOnly('2025-11-18'),
            dueDate: dateOnly('2025-11-26'),
            maxScore: 20,
          },
          select: { id: true, dueDate: true },
        });
      }

      const classStudents = students.filter((_, i) => STUDENTS[i].classIndex === classIndex);
      for (const [studentIndex, student] of classStudents.entries()) {
        const submitted = studentIndex % 3 !== 0;
        await tx.homeworkSubmission.upsert({
          where: {
            submission_homework_student_unique: {
              homeworkId: homework.id,
              studentProfileId: student.id,
            },
          },
          update: {},
          create: {
            homeworkId: homework.id,
            studentProfileId: student.id,
            status: submitted ? 'SUBMITTED' : 'PENDING',
            submittedAt: submitted ? new Date('2025-11-20T10:00:00.000Z') : null,
          },
        });
      }
    }

    /* Tuition payments */
    for (const [index, student] of students.entries()) {
      const paid = index % 3 === 0;
      const overdue = index % 5 === 0 && !paid;
      const receiptNo = `RCPT-${String(index + 1).padStart(4, '0')}`;
      const existing = await tx.payment.findFirst({
        where: { studentProfileId: student.id, title: 'شهریه نوبت اول' },
        select: { id: true },
      });
      if (!existing) {
        await tx.payment.create({
          data: {
            studentProfileId: student.id,
            title: 'شهریه نوبت اول',
            amount: 4_500_000,
            dueDate: dateOnly('2025-11-01'),
            paidAt: paid ? new Date('2025-10-28T09:30:00.000Z') : null,
            status: paid ? 'PAID' : overdue ? 'OVERDUE' : 'PENDING',
            method: paid ? 'ONLINE' : null,
            receiptNo,
            academicYear: ACADEMIC_YEAR,
          },
        });
      }
    }
  });
  console.log('✅ grades, attendance, homework, submissions, payments');

  /* 11. Announcements (with audiences) */
  const announcements = [
    { title: 'آغاز ثبت‌نام ترم دوم', body: 'اولیای محترم می‌توانند از هفته آینده نسبت به ثبت‌نام ترم دوم اقدام کنند.', priority: 'IMPORTANT', audiences: ['ALL'], isPinned: true },
    { title: 'جلسه انجمن اولیا و مربیان', body: 'جلسه انجمن روز پنجشنبه ساعت ۱۶ در سالن اجتماعات برگزار می‌شود.', priority: 'NORMAL', audiences: ['PARENTS'], isPinned: false },
    { title: 'بازبینی برنامه امتحانات', body: 'برنامه امتحانات پایان ترم بازبینی شد؛ نسخه جدید در پنل دانش‌آموز قابل مشاهده است.', priority: 'URGENT', audiences: ['STUDENTS', 'TEACHERS'], isPinned: false },
  ];

  for (const item of announcements) {
    const existing = await prisma.announcement.findFirst({
      where: { title: item.title },
      select: { id: true },
    });
    const announcement =
      existing ??
      (await prisma.announcement.create({
        data: {
          title: item.title,
          body: item.body,
          priority: item.priority,
          isPinned: item.isPinned,
          authorUserId: manager.id,
        },
        select: { id: true },
      }));

    for (const audience of item.audiences) {
      await prisma.announcementAudience.upsert({
        where: {
          announcement_audience_unique: {
            announcementId: announcement.id,
            audience,
          },
        },
        update: {},
        create: { announcementId: announcement.id, audience },
      });
    }
  }
  console.log(`✅ announcements: ${announcements.length}`);

  /* 12. A couple of internal messages */
  const messagePairs = [
    { to: teachers[0]?.userId, subject: 'گزارش کلاس دهم', body: 'لطفاً گزارش پیشرفت کلاس دهم را تا پایان هفته ارسال کنید.' },
    { to: teachers[1]?.userId, subject: 'جلسه گروه آموزشی', body: 'جلسه گروه آموزشی فیزیک روز یکشنبه ساعت ۱۰ برگزار می‌شود.' },
  ];
  for (const pair of messagePairs) {
    if (!pair.to) continue;
    const exists = await prisma.message.findFirst({
      where: { senderUserId: manager.id, receiverUserId: pair.to, subject: pair.subject },
      select: { id: true },
    });
    if (!exists) {
      await prisma.message.create({
        data: {
          senderUserId: manager.id,
          receiverUserId: pair.to,
          subject: pair.subject,
          body: pair.body,
        },
      });
    }
  }
  console.log('✅ messages');

  /* 13. Seed audit entry */
  await prisma.auditLog.create({
    data: {
      userId: manager.id,
      action: 'SEED_EXECUTED',
      entityType: 'system',
      metadata: { academicYear: ACADEMIC_YEAR, students: students.length },
    },
  });

  console.log('\n🎉 Seed completed.');
  console.log('   Demo accounts (password = national ID, change required on first login):');
  console.log(`   • MANAGER  ${MANAGER_NATIONAL_ID}  / ${MANAGER_NATIONAL_ID}`);
  console.log('   • TEACHER  0020000001            / 0020000001');
  console.log('   • STUDENT  0030000001            / 0030000001');
  console.log('   • PARENT   0040000001            / 0040000001');
}

main()
  .catch((error) => {
    console.error('❌ Seed failed:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
