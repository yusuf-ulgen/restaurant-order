export type StaffRole = 'RestaurantAdmin' | 'BranchManager' | 'Cashier' | 'Waiter' | 'Kitchen' | 'Bar';
export type StaffStatus = 'Active' | 'Suspended' | 'Disabled';

export interface StaffMemberDto {
  userId: string;
  email: string;
  role: StaffRole;
  branchId?: string | null;
  status: StaffStatus;
  createdAtUtc: string;
  displayName?: string | null;
  /** Kişi daveti henüz kabul etmedi; giriş yapamaz. */
  isInvitationPending: boolean;
  hasPin: boolean;
  concurrencyToken: string;
}

/** PIN'iyle onay verebilecek şube müdürü. */
export interface SupervisorDto {
  userId: string;
  displayName: string;
}
