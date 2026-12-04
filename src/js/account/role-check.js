// Which sign-in option may open which account (docs/ROLES.md). The option the person picks must be the account's real role.
// One exception: a driver who is not approved yet is a normal user, and signs in on the Driver option to apply on the driver page.
export const ROLES = ['user', 'driver', 'volunteer', 'admin'];
export const roleAllowed = (pick, role) => pick === role || (pick === 'driver' && role === 'user');
