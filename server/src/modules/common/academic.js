/**
 * Pure helpers for grade/attendance aggregation, shared by the student and
 * parent modules (both read the same `Grade` / `Attendance` shapes).
 */

function round2(value) {
  return Math.round(value * 100) / 100;
}

/** Coefficient-weighted average per subject, normalized to a 0..20 scale. */
export function computeSubjectAverages(grades) {
  const bySubject = new Map();

  for (const grade of grades) {
    const key = grade.subjectId;
    if (!bySubject.has(key)) {
      bySubject.set(key, {
        subjectId: grade.subjectId,
        subjectName: grade.subject?.name ?? null,
        subjectCode: grade.subject?.code ?? null,
        weightedScore: 0,
        totalCoefficient: 0,
        gradeCount: 0,
      });
    }
    const entry = bySubject.get(key);
    const score = Number(grade.score);
    const maxScore = Number(grade.maxScore) || 20;
    const normalized = (score / maxScore) * 20;
    entry.weightedScore += normalized * grade.coefficient;
    entry.totalCoefficient += grade.coefficient;
    entry.gradeCount += 1;
  }

  return [...bySubject.values()].map((entry) => ({
    subjectId: entry.subjectId,
    subjectName: entry.subjectName,
    subjectCode: entry.subjectCode,
    gradeCount: entry.gradeCount,
    average: entry.totalCoefficient > 0 ? round2(entry.weightedScore / entry.totalCoefficient) : null,
  }));
}

/** Unweighted mean of the subject averages (each subject counts once). */
export function computeOverallAverage(subjectAverages) {
  const valid = subjectAverages.filter((entry) => entry.average !== null);
  if (valid.length === 0) return null;
  const sum = valid.reduce((acc, entry) => acc + entry.average, 0);
  return round2(sum / valid.length);
}

export function computeAttendanceStats(records) {
  const stats = { totalDays: records.length, present: 0, absent: 0, late: 0, excused: 0 };
  for (const record of records) {
    if (record.status === 'PRESENT') stats.present += 1;
    else if (record.status === 'ABSENT') stats.absent += 1;
    else if (record.status === 'LATE') stats.late += 1;
    else if (record.status === 'EXCUSED') stats.excused += 1;
  }
  stats.attendanceRate =
    stats.totalDays > 0 ? round2(((stats.present + stats.late) / stats.totalDays) * 100) : null;
  return stats;
}
