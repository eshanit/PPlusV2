// The paper tool's scoring legend. Only one score is recorded; each score has
// two meanings: what the mentee demonstrates, and how involved the mentor
// needed to be. Keep in step with SCORE_LABELS and MENTOR_LABELS in the
// monitoring app's evaluationItemData.ts.
export const MENTEE_MEANINGS = {
    1: 'Does not demonstrate competency',
    2: 'Demonstrates basic competency',
    3: 'Demonstrates satisfactory competency',
    4: 'Demonstrates advanced competency',
    5: 'Demonstrates exceptional competency',
};

export const MENTOR_MEANINGS = {
    1: 'I had to do',
    2: 'I needed to talk them through',
    3: 'I needed to prompt',
    4: 'I needed to be there just in case',
    5: 'I did not need to be there',
};

/** Both meanings of a score on one line, for tooltips. */
export const scoreMeaning = (score) =>
    MENTEE_MEANINGS[score] ? `Mentee: ${MENTEE_MEANINGS[score]} · Mentor: "${MENTOR_MEANINGS[score]}"` : null;
