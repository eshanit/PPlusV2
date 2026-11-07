// Reasons a competency can't be assessed at the mentee's facility. Keep in step
// with NOT_ASSESSABLE_REASONS in the monitoring app and REASONS in
// NotAssessableController.
export const NOT_ASSESSABLE_LABELS = {
    medicine_unavailable: 'Medicine not available',
    lab_test_unavailable: 'Laboratory test not available',
    equipment_unavailable: 'Equipment or imaging not available',
    referral_unavailable: 'Referral service not available',
    service_not_offered: 'Service not offered at this facility',
    patient_group_not_seen: 'Patient group not seen at this facility',
    not_locally_relevant: 'Not relevant in the local context',
    outside_scope_of_practice: "Outside the mentee's scope of practice",
    other: 'Other',
};

export const notAssessableLabel = (reason) => NOT_ASSESSABLE_LABELS[reason] ?? reason;
