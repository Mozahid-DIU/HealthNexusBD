"""The HealthNexus BD class model: classes, attributes, operations and relations (drawn by slides_class_v3.py).

Classes and attributes follow backend/prisma/schema.prisma; operations are the main service actions of each class.
Every multiplicity is the cardinality the ER diagram reads from the schema. Relations between two classes that the
schema only reaches through a third table (Patient and Doctor, many to many) go through that class: AccessSession
for the consent and MedicalRecord for the visits.
"""

CLASSES = {
    'User': (['id: UUID', 'email: String', 'phone: String', 'passwordHash: String', 'role: UserRole',
              'status: UserStatus', 'tokenVersion: Int'],
             ['login()', 'logout()', 'resetPassword()']),
    'Admin': (['fullName: String', 'adminLevel: AdminLevel'],
              ['approveProvider()', 'rejectProvider()', 'suspendUser()', 'reviewEmergency()']),
    'AuditLog': (['action: AuditAction', 'resource: String', 'ipAddress: String', 'createdAt: DateTime'],
                 ['record()']),
    'DiagnosticLab': (['licenseNumber: String', 'centerName: String', 'address: String', 'isApproved: Boolean'],
                      ['searchPatient()', 'uploadReport()', 'viewUploads()']),
    'Patient': (['uhid: String', 'fullName: String', 'dateOfBirth: Date', 'bloodGroup: String',
                 'allergies: String[]', 'chronicDiseases: String[]'],
                ['register()', 'updateProfile()', 'denyRequest()', 'revokeAccess()', 'viewAccessLog()',
                 'askAssistant()']),
    'AccessSession': (['kind: AccessKind', 'status: SessionStatus', 'reason: String', 'grantedAt: DateTime',
                       'expiresAt: DateTime', 'reviewOutcome: ReviewOutcome'],
                      ['isActive()', 'revoke()']),
    'Doctor': (['bmdcNumber: String', 'fullName: String', 'specialization: String', 'isBmdcVerified: Boolean'],
               ['searchPatient()', 'requestAccess()', 'verifyOtp()', 'recordVisit()', 'askTheChart()',
                'breakGlass()']),
    'LabReport': (['testName: String', 'fileRefEncrypted: String', 'uploadedAt: DateTime'], ['openFile()']),
    'Nominee': (['name: String', 'relation: String', 'phone: String', 'verifiedAt: DateTime'], ['confirmPhone()']),
    'Notification': (['type: NotificationType', 'title: String', 'body: String', 'readAt: DateTime'],
                     ['markRead()']),
    'OtpToken': (['codeHash: String', 'sentTo: OtpRecipient', 'attempts: Int', 'expiresAt: DateTime'],
                 ['verify(code)']),
    'AiSummary': (['summary: String', 'allergyAlerts: Json', 'interactionAlerts: Json', 'model: String'], []),
    'MedicalRecord': (['diagnosis: String', 'symptoms: String[]', 'contentEncrypted: String',
                       'followUpDate: Date'], ['decryptNote()']),
    'Prescription': (['medications: Json', 'recommendedTests: Json', 'notes: String'], []),
}

# (class, class, kind, multiplicity at the first class, multiplicity at the second class)
#   gen   generalization, the arrow points at the second class (the superclass)
#   part  composition, the first class is the whole: its parts are deleted with it (onDelete: Cascade)
#   assoc plain association
RELATIONS = [
    ('Patient', 'User', 'gen', '', ''),
    ('Doctor', 'User', 'gen', '', ''),
    ('DiagnosticLab', 'User', 'gen', '', ''),
    ('Admin', 'User', 'gen', '', ''),
    ('User', 'AuditLog', 'assoc', '1', '0..*'),              # the actor
    ('Patient', 'AuditLog', 'assoc', '0..1', '0..*'),        # the patient whose data was touched
    ('Patient', 'AccessSession', 'assoc', '1', '0..*'),
    ('Doctor', 'AccessSession', 'assoc', '1', '0..*'),
    ('Admin', 'AccessSession', 'assoc', '0..1', '0..*'),     # reviews emergency access
    ('Patient', 'OtpToken', 'assoc', '1', '0..*'),
    ('Doctor', 'OtpToken', 'assoc', '1', '0..*'),
    ('AccessSession', 'OtpToken', 'assoc', '0..1', '0..1'),
    ('Patient', 'MedicalRecord', 'assoc', '1', '0..*'),
    ('Doctor', 'MedicalRecord', 'assoc', '0..1', '0..*'),
    ('MedicalRecord', 'AiSummary', 'part', '1', '0..*'),
    ('MedicalRecord', 'Prescription', 'part', '1', '0..*'),
    ('MedicalRecord', 'LabReport', 'assoc', '0..1', '0..*'),
    ('Patient', 'LabReport', 'assoc', '1', '0..*'),
    ('DiagnosticLab', 'LabReport', 'assoc', '1', '0..*'),
    ('Patient', 'Nominee', 'assoc', '1', '0..2'),
    ('Patient', 'Notification', 'assoc', '1', '0..*'),
]
