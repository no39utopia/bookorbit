import { computed } from 'vue'
import type { usePermissions } from '../composables/usePermissions'

interface FakeAccount {
  isSuperuser?: boolean
  isDemoRestricted?: boolean
}

/**
 * Stands in for `usePermissions` in component specs. `granted` answers for the account's own
 * permissions: library roles combine with explicit grants only, so a superuser flag widens
 * `hasPermission` but never `hasExplicitPermission`.
 */
export function fakePermissions(granted: (name: string) => boolean, account: FakeAccount = {}): ReturnType<typeof usePermissions> {
  return {
    hasPermission: (name: string) => account.isSuperuser === true || granted(name),
    hasExplicitPermission: granted,
    isSuperuser: computed(() => account.isSuperuser === true),
    isDemoRestrictedAccount: computed(() => account.isDemoRestricted === true),
    userPermissions: computed(() => []),
  }
}

/** A `vi.mock` factory result for `@/features/auth/composables/usePermissions`. */
export function fakePermissionsModule(granted: (name: string) => boolean, account?: FakeAccount) {
  return { usePermissions: () => fakePermissions(granted, account) }
}
