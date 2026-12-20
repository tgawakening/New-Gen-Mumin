type NameFields = {
  firstName?: string | null;
  lastName?: string | null;
  displayName?: string | null;
};

type RosterLearner = {
  displayName?: string | null;
  user?: NameFields | null;
  registrationStudents?: readonly NameFields[];
};

function fullName(person?: NameFields | null) {
  return [person?.firstName, person?.lastName].filter(Boolean).join(" ").trim();
}

/**
 * A few legacy learner profiles inherited a parent account label.
 * Clean the presentation only, never the stored name, identity, or roster key.
 */
export function cleanLearnerRosterName(value?: string | null) {
  return (value ?? "").trim().replace(/\s+/g, " ")
    .replace(/(?:['’]s)?(?:[\s._\-\u2013\u2014]*\(\s*parent\s*\)|[\s._\-\u2013\u2014]*parent)$/iu, "")
    .trim();
}

/** Prefer the existing learner display name, then linked child registration
 * names and the learner account. Never fall back to the guardian's name/email. */
export function learnerRosterName(student: RosterLearner) {
  const profile = cleanLearnerRosterName(student.displayName);
  if (profile) return profile;
  for (const registration of student.registrationStudents ?? []) {
    const registered = cleanLearnerRosterName(fullName(registration)) || cleanLearnerRosterName(registration.displayName);
    if (registered) return registered;
  }
  return cleanLearnerRosterName(fullName(student.user)) || "Learner";
}
