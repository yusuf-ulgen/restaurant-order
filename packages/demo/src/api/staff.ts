import type { StaffMemberDto, TerminalContextDto, UserPrincipalDto } from '@restaurant-order/contracts';
import { bump, DemoHttpError, DemoRequest, omit, route, touch } from '../http';
import { DemoStaff, DemoState, newId, nowIso } from '../state';

const HOUR = 3_600_000;

const staffDto = (s: DemoStaff): StaffMemberDto => omit(s, 'pin');

function findStaff(state: DemoState, userId: string | undefined): DemoStaff {
  const member = state.staff.find((s) => s.userId === userId);
  if (!member) throw new DemoHttpError(404, 'Personel bulunamadı.');
  return member;
}

/** Müdür onayı: oturumdaki kişi yetkiliyse ayrıca istenmez. */
export function requireApproval({ state, identity, body }: DemoRequest): void {
  if (identity.role === 'BranchManager' || identity.role === 'RestaurantAdmin') return;
  const supervisor = state.staff.find((s) => s.userId === body.supervisorUserId && s.role === 'BranchManager' && s.status === 'Active');
  if (!supervisor?.pin || supervisor.pin !== body.supervisorPin) throw new DemoHttpError(403, 'Müdür onayı geçersiz.', 'SUPERVISOR_APPROVAL_REQUIRED');
}

function principal({ state, identity }: DemoRequest): UserPrincipalDto {
  return {
    userId: identity.userId!, email: identity.email!, role: identity.role!, tenantId: identity.role === 'SuperAdmin' ? null : state.tenantId, branchId: identity.branchId ?? null, securityVersion: 1,
  };
}

/** Demo cihazı hep ilk şubeye kayıtlıdır. */
function terminal(state: DemoState): TerminalContextDto {
  const branch = state.branches[0]!;
  return { terminalId: branch.id, tenantId: state.tenantId, branchId: branch.id, terminalName: branch.name, deviceIdentifier: 'demo', isActive: true };
}

function pinLogin(request: DemoRequest) {
  const { state, identity, body } = request;
  const matches = state.staff.filter((s) => s.pin && s.pin === body.pin && s.status === 'Active' && s.branchId === terminal(state).branchId);
  if (matches.length > 1) throw new DemoHttpError(401, 'Bu PIN birden çok kişide var. Yönetim panelinden değiştirin.');
  const member = matches[0];
  if (!member) throw new DemoHttpError(401, 'PIN hatalı. Demo PIN kodları sayfanın üstünde yazar.');
  Object.assign(identity, { userId: member.userId, role: member.role, email: member.email, branchId: member.branchId });
  const at = nowIso();
  const expires = new Date(Date.now() + 12 * HOUR).toISOString();
  return {
    user: principal(request), accessTokenExpiresAt: expires, refreshTokenExpiresAt: expires,
    session: { id: newId(), authMethod: 'Pin', sessionState: 'Active', createdAtUtc: at, lastActivityUtc: at, expiresAtUtc: expires, isCurrent: true },
  };
}

const logout = ({ identity }: DemoRequest): undefined => {
  for (const key of ['userId', 'role', 'email', 'branchId'] as const) delete identity[key];
  return undefined;
};

/** Demo parola kabul etmez: kişi yanlışlıkla gerçek parolasını yazsa da denetlenmez, saklanmaz ve bir yere gönderilmez. */
const refusePassword = () => {
  throw new DemoHttpError(401, 'Demo sürümünde parola gerekmez. Sayfanın üstündeki giriş düğmesini kullanın.');
};

export const staffRoutes = [
  route('GET', '/auth/me', (r) => {
    if (!r.identity.role) throw new DemoHttpError(401, 'Oturum yok.');
    return principal(r);
  }),
  route('POST', '/auth/login', refusePassword),
  route('POST', '/auth/refresh', () => {
    throw new DemoHttpError(401, 'Oturum yok.');
  }),
  route('POST', '/auth/logout', logout),
  route('POST', '/auth/pin/login', pinLogin),
  route('POST', '/auth/pin/logout', logout),
  route('POST', '/auth/pin/set', ({ state, body }) => {
    const member = findStaff(state, body.userId);
    if (!/^\d{4}$/.test(body.pin ?? '')) throw new DemoHttpError(400, 'PIN 4 haneli olmalı.');
    Object.assign(member, { pin: body.pin, hasPin: true });
    bump(member);
    return undefined;
  }),
  route('GET', '/terminals/current', ({ state }) => terminal(state)),
  route('POST', '/terminals/activate', ({ state }) => terminal(state)),
  route('POST', '/terminals/deactivate', logout),

  route('GET', '/staff', ({ state, query }) => {
    const branchId = query.get('branchId');
    return state.staff.filter((s) => !s.branchId || !branchId || s.branchId === branchId).map(staffDto);
  }),
  route('GET', '/staff/branches/*/supervisors', ({ state, params }) =>
    state.staff.filter((s) => s.role === 'BranchManager' && s.pin && s.status === 'Active' && s.branchId === params[0]).map((s) => ({ userId: s.userId, displayName: s.displayName ?? s.email }))),
  route('POST', '/staff/invite', ({ state, body }) => {
    const branchId = body.role === 'RestaurantAdmin' ? null : body.branchId;
    if (state.staff.some((s) => s.email === body.email && s.branchId === branchId)) throw new DemoHttpError(409, 'Bu kişi zaten kayıtlı.');
    const member: DemoStaff = {
      userId: newId(), email: body.email, role: body.role, branchId, status: 'Active', createdAtUtc: nowIso(), displayName: body.displayName, isInvitationPending: true, hasPin: false, concurrencyToken: newId(),
    };
    state.staff.push(member);
    return staffDto(member);
  }),
  route('POST', '/staff/accept-invitation', refusePassword),
  route('POST', '/staff/reset-password', refusePassword),
  route('POST', '/staff/forgot-password', () => undefined),
  route('PUT', '/staff/*', (r) => {
    const member = findStaff(r.state, r.params[0]);
    touch(member, r);
    const { role = member.role, displayName = member.displayName } = r.body;
    return staffDto(Object.assign(member, { role, displayName }));
  }),
  route('POST', '/staff/*/status', (r) => {
    const member = findStaff(r.state, r.params[0]);
    member.status = r.body.status;
    bump(member);
    return staffDto(member);
  }),
  route('POST', '/staff/*/resend-invitation', (r) => staffDto(findStaff(r.state, r.params[0]))),
];
