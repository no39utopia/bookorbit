import { ref } from 'vue'
import { flushPromises, shallowMount, type VueWrapper } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Library } from '@bookorbit/types'
import { i18n } from '@/i18n'
import { useLibraryCreator } from '../../composables/useLibraryCreator'
import { ADMINISTRATIVE_STORAGE, STORAGE_SCOPE_SWITCH } from '../../composables/useLibraryPathApi'
import LibraryCreatorDetails from '../LibraryCreatorDetails.vue'
import LibraryCreatorFolders from '../LibraryCreatorFolders.vue'
import LibraryCreatorModal from '../LibraryCreatorModal.vue'
import LibraryCreatorScanner from '../LibraryCreatorScanner.vue'

const apiMock = vi.hoisted(() => vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>())

const authUser = vi.hoisted(() => ({ current: { id: 1, isSuperuser: true, permissions: [] as string[] } }))

vi.mock('@/features/auth/composables/useAuth', () => ({ useAuth: () => ({ user: ref(authUser.current) }) }))
vi.mock('../../composables/useLibraryCapabilities', () => ({
  useLibraryCapabilities: () => ({
    capabilities: ref({ canCreatePersonalLibrary: true }),
    canCreate: ref(true),
    canUseAdministrativeStorage: ref(true),
    loading: ref(false),
    error: ref(null),
    refresh: vi.fn<() => Promise<void>>(),
  }),
}))
vi.mock('../../composables/useLibraries', () => ({
  useLibraries: () => ({
    libraries: ref([{ id: 9, accessLevel: 'owner' }]),
    loading: ref(false),
    error: ref(null),
    refreshLibraries: vi.fn<() => Promise<void>>(),
  }),
}))
vi.mock('@/lib/api', () => ({ api: apiMock }))

/** The editor reads the viewport to decide between the section rail and the drill-in list. */
function stubViewport(wide: boolean) {
  window.matchMedia = vi.fn<(query: string) => unknown>().mockImplementation((query: string) => ({
    matches: query.includes('min-width') ? wide : !wide,
    media: query,
    onchange: null,
    addEventListener: vi.fn<() => void>(),
    removeEventListener: vi.fn<() => void>(),
    addListener: vi.fn<() => void>(),
    removeListener: vi.fn<() => void>(),
    dispatchEvent: vi.fn<() => void>(),
  })) as unknown as typeof window.matchMedia
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function makeLibrary(overrides: Partial<Library> = {}): Library {
  return {
    ...useLibraryCreator().form,
    id: 9,
    name: 'Fantasy',
    icon: 'Swords',
    folders: [{ id: 1, path: '/books', createdAt: '2026-01-01T00:00:00.000Z' }],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  } as unknown as Library
}

function navButton(wrapper: VueWrapper, label: string) {
  const button = wrapper.findAll('nav button').find((candidate) => candidate.text().startsWith(label))
  if (!button) throw new Error(`No section named ${label}`)
  return button
}

function footerButton(wrapper: VueWrapper, label: string) {
  const button = wrapper.findAll('footer button').find((candidate) => candidate.text().includes(label))
  if (!button) throw new Error(`No footer button named ${label}`)
  return button
}

async function mountCreator(props: Record<string, unknown> = {}, stubs: Record<string, unknown> = {}, useAdminStorage = true) {
  const wrapper = shallowMount(LibraryCreatorModal, {
    props: { administrative: true, ...props },
    attachTo: document.body,
    global: { stubs: { teleport: true, ...stubs } },
  })
  await flushPromises()
  const storage = wrapper.findAll('button').find((button) => button.text().includes('Use administrative storage'))
  if (storage && useAdminStorage) {
    await storage.trigger('click')
    await flushPromises()
  }
  if (window.matchMedia('(min-width: 768px)').matches) {
    await navButton(wrapper, i18n.global.t(`library.creator.nav.${String(props.initialSection ?? 'details')}`)).trigger('click')
  } else {
    const back = wrapper.findAll('button').find((button) => button.attributes('aria-label') === 'Back')
    if (back) await back.trigger('click')
  }
  return wrapper
}

describe('LibraryCreatorModal', () => {
  beforeEach(() => {
    i18n.global.locale.value = 'en'
    stubViewport(true)
    apiMock.mockImplementation(async () => jsonResponse(null))
  })

  afterEach(() => {
    document.body.innerHTML = ''
    apiMock.mockReset()
    vi.restoreAllMocks()
  })

  it('renders an accessible sheet that names what a new library still needs', async () => {
    const wrapper = await mountCreator()

    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.attributes('aria-modal')).toBe('true')
    expect(dialog.attributes('aria-labelledby')).toBe('library-creator-title')
    expect(wrapper.get('#library-creator-title').text()).toBe('New library')
    expect(wrapper.get('button[aria-label="Close library creator"]')).toBeTruthy()
    expect(navButton(wrapper, 'Library').text()).toContain('Needs a name')
    expect(navButton(wrapper, 'Folders').text()).toContain('Needs a folder')
    expect(footerButton(wrapper, 'Create library').attributes('disabled')).toBeDefined()
    wrapper.unmount()
  })

  it('lets the folder picker switch a superuser between personal and all storage while creating', async () => {
    const wrapper = await mountCreator({}, {}, false)
    // Children see what the editor provides; the folder picker uses these two.
    const provides = (wrapper.findComponent(LibraryCreatorDetails).vm.$ as unknown as { provides: Record<symbol, unknown> }).provides
    const scope = provides[ADMINISTRATIVE_STORAGE as symbol] as { value: boolean }
    const scopeSwitch = provides[STORAGE_SCOPE_SWITCH as symbol] as { available: { value: boolean }; toggle: () => void }

    expect(scopeSwitch.available.value).toBe(true)
    expect(scope.value).toBe(false)
    scopeSwitch.toggle()
    await flushPromises()
    expect(scope.value).toBe(true)
    scopeSwitch.toggle()
    await flushPromises()
    expect(scope.value).toBe(false)
    wrapper.unmount()
  })

  it('offers every section while creating, with no step order to follow', async () => {
    const wrapper = await mountCreator()

    await navButton(wrapper, 'Metadata').trigger('click')

    expect(wrapper.find('main').text()).toContain('Which file leads when a book has several')
    wrapper.unmount()
  })

  it('shows secondary formats in the metadata priority list without expanding it', async () => {
    const library = makeLibrary({ accessLevel: 'owner' })
    apiMock.mockImplementation(async (url) => {
      const path = String(url).split('?')[0]!
      if (path.endsWith('/stats'))
        return jsonResponse({ totalBooks: 1, totalSizeBytes: 300, formatCounts: { epub: 1 }, heldFormatCounts: { epub: 1, kepub: 1 } })
      return jsonResponse(path.endsWith('/libraries/9') ? library : null)
    })
    const wrapper = await mountCreator({ library, initialSection: 'metadata' }, { LibraryCreatorMetadata: false, LibraryCreatorCard: false })

    const rows = wrapper.get('ol[aria-labelledby="primary-file-title"]').findAll('li')
    expect(rows.find((row) => row.text().includes('KEPUB e-book'))?.text()).toMatch(/KEPUB e-book\s*1/)
    wrapper.unmount()
  })

  it('creates from two personal folders and keeps failed sharing available for retry', async () => {
    const folders = ['/books/alice/Novels', '/books/alice/Comics']
    const library = makeLibrary({ id: 71, accessLevel: 'owner' })
    let allowSecondGrant = false
    apiMock.mockImplementation(async (url, options) => {
      const path = String(url)
      if (path.endsWith('/assignable-users'))
        return jsonResponse([
          { id: 2, username: 'bob', name: 'Bob' },
          { id: 3, username: 'sam', name: 'Sam' },
        ])
      if (path.endsWith('/libraries/personal')) return jsonResponse(library, 201)
      if (path.endsWith('/71/access') && options?.method === 'POST') {
        const userId = JSON.parse(String(options.body)).userId
        return jsonResponse(null, userId === 2 || allowSecondGrant ? 201 : 409)
      }
      return jsonResponse([])
    })
    const wrapper = await mountCreator({ administrative: false }, { LibraryCreatorAccess: false, LibraryCreatorCard: false }, false)
    expect(navButton(wrapper, 'Folders').text()).toContain('New folder by default')
    const details = wrapper.getComponent(LibraryCreatorDetails)
    details.vm.$emit('update:name', 'Personal')
    details.vm.$emit('update:icon', 'Swords')
    await navButton(wrapper, 'Folders').trigger('click')
    expect(wrapper.getComponent(LibraryCreatorFolders).props('personalCreation')).toBe(true)
    wrapper.getComponent(LibraryCreatorFolders).vm.$emit('update:folders', folders)
    await navButton(wrapper, 'Access').trigger('click')
    await flushPromises()
    for (const [id, role] of [
      ['2', 'editor'],
      ['3', 'owner'],
    ] as const) {
      await wrapper.get('#library-access-user').setValue(id)
      await wrapper.get('#library-access-level').setValue(role)
      await wrapper
        .get('#library-access-user')
        .element.closest('form')!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      await flushPromises()
    }
    await footerButton(wrapper, 'Create library').trigger('click')
    await flushPromises()
    expect(JSON.parse(String(apiMock.mock.calls.find(([url]) => String(url).endsWith('/libraries/personal'))?.[1]?.body)).folders).toEqual(folders)
    const grants = () =>
      apiMock.mock.calls
        .filter(([url, options]) => String(url).endsWith('/71/access') && options?.method === 'POST')
        .map(([, options]) => JSON.parse(String(options?.body)))
    expect(grants()).toEqual([
      { userId: 2, accessLevel: 'editor' },
      { userId: 3, accessLevel: 'owner' },
    ])
    expect(wrapper.get('[role="alert"]').text()).toContain('Sam')
    expect(wrapper.emitted('saved')).toBeUndefined()
    allowSecondGrant = true
    await wrapper.get('[role="alert"] button').trigger('click')
    await flushPromises()
    expect(grants()).toHaveLength(3)
    expect(grants()[2]).toEqual({ userId: 3, accessLevel: 'owner' })
    expect(wrapper.emitted('saved')).toEqual([[library]])
    wrapper.unmount()
  })

  it('checks a folder as soon as it is added and enables create once the essentials are in', async () => {
    apiMock.mockImplementation(async (url) =>
      String(url).split('?')[0]!.endsWith('/prescan')
        ? jsonResponse({ paths: [{ path: '/books', accessible: true, fileCount: 1284 }], totalFiles: 1284 })
        : jsonResponse(null),
    )
    const wrapper = await mountCreator()

    const details = wrapper.getComponent(LibraryCreatorDetails)
    details.vm.$emit('update:name', 'Fantasy')
    details.vm.$emit('update:icon', 'Swords')
    await navButton(wrapper, 'Folders').trigger('click')
    wrapper.getComponent(LibraryCreatorFolders).vm.$emit('update:folders', ['/books'])
    await flushPromises()

    expect(apiMock).toHaveBeenCalledWith(
      '/api/v1/libraries/prescan?scope=admin',
      expect.objectContaining({ body: JSON.stringify({ paths: ['/books'] }) }),
    )
    expect(navButton(wrapper, 'Folders').text()).toContain('1 folder · 1,284 files')
    expect(footerButton(wrapper, 'Create library').attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it('asks in the footer before discarding changes, instead of a browser dialog', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm')
    const wrapper = await mountCreator()

    wrapper.getComponent(LibraryCreatorDetails).vm.$emit('update:name', 'Draft')
    await wrapper.vm.$nextTick()
    await footerButton(wrapper, 'Cancel').trigger('click')

    expect(wrapper.get('footer').text()).toContain('Discard your unsaved changes?')
    expect(wrapper.emitted('close')).toBeUndefined()
    await footerButton(wrapper, 'Discard').trigger('click')

    expect(wrapper.emitted('close')).toEqual([[]])
    expect(confirmSpy).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('uses fetched saved settings after deliberate administrator activation', async () => {
    const full = { ...makeLibrary({ id: 7, name: 'Library' }), addedAtSource: 'file_created' }
    apiMock.mockImplementation(async (url) => jsonResponse(String(url).split('?')[0]!.endsWith('/libraries/7') ? full : null))
    const listEntry = { id: 7, name: 'Library', folders: [], coverAspectRatio: '2/3' } as unknown as Library

    const wrapper = await mountCreator({ library: listEntry })
    expect(wrapper.findComponent(LibraryCreatorScanner).exists()).toBe(false)
    await wrapper.get('button.underline').trigger('click')
    await flushPromises()
    await navButton(wrapper, 'Scanning').trigger('click')

    const scanner = wrapper.getComponent(LibraryCreatorScanner)
    expect(scanner.props('addedAtSource')).toBe('file_created')
    expect(scanner.props('storedAddedAtSource')).toBe('file_created')
    expect(scanner.props('organizationModeLocked')).toBe(true)
    wrapper.unmount()
  })

  describe('folders while editing', () => {
    const notOwned = { id: 7, name: 'Shared', folders: [{ id: 1, path: '/srv/shared', createdAt: '2026-01-01T00:00:00.000Z' }] }
    function patchCalls() {
      return apiMock.mock.calls.filter((call) => call[1]?.method === 'PATCH')
    }

    it('lets a superuser owner manage folders across all storage without Administrator Mode', async () => {
      const library = makeLibrary({ accessLevel: 'owner' })
      apiMock.mockImplementation(async (url) => jsonResponse(String(url).split('?')[0]!.endsWith('/libraries/9') ? library : null))
      const wrapper = await mountCreator({ library, initialSection: 'folders' })

      expect(navButton(wrapper, 'Folders').attributes('aria-current')).toBe('true')
      expect(wrapper.text()).not.toContain('Enable Administrator Mode')
      expect(wrapper.text()).not.toContain('Use administrative storage')
      // With nothing to say, the status bar above the footer is not drawn as an empty row.
      expect(wrapper.findAll('[role="status"]').filter((bar) => bar.classes().includes('border-t'))).toHaveLength(0)
      wrapper.getComponent(LibraryCreatorFolders).vm.$emit('update:folders', ['/books', '/comics'])
      await wrapper.vm.$nextTick()
      await footerButton(wrapper, 'Save changes').trigger('click')
      await flushPromises()

      const [url, init] = patchCalls()[0]!
      expect(String(url)).toBe('/api/v1/libraries/9?scope=admin')
      expect(JSON.parse(String(init!.body)).folders).toEqual(['/books', '/comics'])
      wrapper.unmount()
    })

    it('keeps an owner who is not a superuser inside personal storage', async () => {
      authUser.current = { id: 2, isSuperuser: false, permissions: [] }
      try {
        const library = makeLibrary({ accessLevel: 'owner' })
        apiMock.mockImplementation(async (url) => jsonResponse(String(url).split('?')[0]!.endsWith('/libraries/9') ? library : null))
        const wrapper = await mountCreator({ library, initialSection: 'folders' })

        expect(navButton(wrapper, 'Folders').attributes('aria-current')).toBe('true')
        wrapper.getComponent(LibraryCreatorFolders).vm.$emit('update:folders', ['/books/reader/a', '/books/reader/b'])
        await wrapper.vm.$nextTick()
        await footerButton(wrapper, 'Save changes').trigger('click')
        await flushPromises()

        expect(String(patchCalls()[0]![0])).toBe('/api/v1/libraries/9')
        wrapper.unmount()
      } finally {
        authUser.current = { id: 1, isSuperuser: true, permissions: [] }
      }
    })

    it('leaves unchanged folders out of an owner save', async () => {
      const library = makeLibrary({ accessLevel: 'owner' })
      apiMock.mockImplementation(async (url) => jsonResponse(String(url).split('?')[0]!.endsWith('/libraries/9') ? library : null))
      const wrapper = await mountCreator({ library })

      wrapper.getComponent(LibraryCreatorDetails).vm.$emit('update:name', 'Epic Fantasy')
      await wrapper.vm.$nextTick()
      await footerButton(wrapper, 'Save changes').trigger('click')
      await flushPromises()

      expect(JSON.parse(String(patchCalls()[0]![1]!.body))).not.toHaveProperty('folders')
      wrapper.unmount()
    })

    it('loads a library the superuser has no role on through the administrator route', async () => {
      const full = makeLibrary(notOwned as Partial<Library>)
      apiMock.mockImplementation(async (url) => {
        const path = String(url)
        if (path === '/api/v1/libraries/7') return jsonResponse({ message: 'No access to this library' }, 403)
        return jsonResponse(path === '/api/v1/libraries/7/settings?scope=admin' ? full : null)
      })
      const wrapper = await mountCreator({ library: notOwned as unknown as Library, administratorMode: true })

      expect(apiMock.mock.calls.some((call) => String(call[0]) === '/api/v1/libraries/7')).toBe(false)
      expect(navButton(wrapper, 'Folders').exists()).toBe(true)
      expect(wrapper.text()).not.toContain('Could not connect')
      wrapper.unmount()
    })

    it('names the refusal instead of a connection problem when a library cannot be read', async () => {
      apiMock.mockImplementation(async (url) =>
        String(url) === '/api/v1/libraries/7' ? jsonResponse({ message: 'No access to this library' }, 403) : jsonResponse(null),
      )
      const wrapper = await mountCreator({ library: notOwned as unknown as Library })

      expect(wrapper.text()).toContain('No access to this library')
      expect(wrapper.text()).not.toContain('Could not connect')
      await wrapper
        .findAll('button')
        .find((button) => button.text().includes('Enable Administrator Mode'))!
        .trigger('click')
      await flushPromises()
      expect(apiMock.mock.calls.some((call) => String(call[0]) === '/api/v1/libraries/7/settings?scope=admin')).toBe(true)
      wrapper.unmount()
    })

    it('shows folders of a library the superuser does not own once Administrator Mode is on', async () => {
      const full = makeLibrary(notOwned as Partial<Library>)
      apiMock.mockImplementation(async (url) => jsonResponse(String(url).split('?')[0]!.endsWith('/libraries/7') ? full : null))
      const wrapper = await mountCreator({ library: notOwned as unknown as Library })

      expect(wrapper.findAll('nav button').some((button) => button.text().startsWith('Folders'))).toBe(false)
      await wrapper
        .findAll('button')
        .find((button) => button.text().includes('Enable Administrator Mode'))!
        .trigger('click')
      await flushPromises()

      expect(navButton(wrapper, 'Folders').exists()).toBe(true)
      expect(wrapper.text()).not.toContain('Use administrative storage')
      expect(wrapper.findAll('[role="status"]').filter((bar) => bar.classes().includes('border-t'))).toHaveLength(1)
      wrapper.unmount()
    })
  })

  it('opens on the section it was asked for', async () => {
    const library = makeLibrary()
    apiMock.mockImplementation(async (url) => jsonResponse(String(url).split('?')[0]!.endsWith('/libraries/9') ? library : null))
    const wrapper = await mountCreator({ library, initialSection: 'access' })

    expect(navButton(wrapper, 'Access').attributes('aria-current')).toBe('true')
    wrapper.unmount()
  })

  it("starts a new library from another one's settings, without its folders", async () => {
    const template = makeLibrary({ name: 'Novels', watch: true, autoScanCronExpression: '0 0 * * 1', fileRenameEnabled: true })
    const wrapper = await mountCreator({ template })

    expect(wrapper.get('#library-creator-title').text()).toBe('New library')
    expect(wrapper.getComponent(LibraryCreatorDetails).props('name')).toBe('Novels copy')
    expect(wrapper.getComponent(LibraryCreatorDetails).props('icon')).toBe('Swords')
    expect(navButton(wrapper, 'Folders').text()).toContain('Needs a folder')
    expect(navButton(wrapper, 'Automation').text()).toContain('Watching · Weekly')
    expect(navButton(wrapper, 'File updates').text()).toContain('Renames')
    expect(apiMock.mock.calls.some((call) => String(call[0]).endsWith('/libraries/9'))).toBe(false)
    wrapper.unmount()
  })

  it('keeps save disabled until something changes while editing', async () => {
    const library = makeLibrary()
    apiMock.mockImplementation(async (url) => jsonResponse(String(url).split('?')[0]!.endsWith('/libraries/9') ? library : null))
    const wrapper = await mountCreator({ library })

    expect(footerButton(wrapper, 'Save changes').attributes('disabled')).toBeDefined()
    wrapper.getComponent(LibraryCreatorDetails).vm.$emit('update:name', 'Epic Fantasy')
    await wrapper.vm.$nextTick()

    expect(footerButton(wrapper, 'Save changes').attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('Unsaved')
    wrapper.unmount()
  })

  it('shows sections as a drill-in list on narrow screens', async () => {
    stubViewport(false)
    const wrapper = await mountCreator()

    expect(wrapper.find('nav').exists()).toBe(false)
    const entry = wrapper.findAll('main button').find((button) => button.text().startsWith('Reading'))!
    await entry.trigger('click')

    expect(wrapper.get('#library-creator-title').text()).toBe('Reading')
    expect(wrapper.find('button[aria-label="Back"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('reports a failed additional share without altering the existing owner', async () => {
    const library = makeLibrary()
    const owner = { userId: 1, username: 'owner', name: 'Owner', accessLevel: 'owner' }
    apiMock.mockImplementation(async (url, init) => {
      if (String(url).split('?')[0]!.endsWith('/assignable-users')) return jsonResponse([{ id: 3, username: 'sam', name: 'Sam Whitfield' }])
      if (String(url).split('?')[0]!.endsWith('/access') && init?.method === 'POST') return jsonResponse({ message: 'Sharing failed' }, 500)
      if (String(url).split('?')[0]!.endsWith('/access')) return jsonResponse([owner])
      if (String(url).split('?')[0] === '/api/v1/libraries/9') return jsonResponse(library)
      return jsonResponse(null)
    })
    const wrapper = await mountCreator({ library, initialSection: 'access' }, { LibraryCreatorAccess: false, LibraryCreatorCard: false })
    await flushPromises()
    await wrapper.get('#library-access-user').setValue('3')
    await wrapper.get('main form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('Sharing failed')
    expect(wrapper.text()).toContain('Owner')
    expect(apiMock.mock.calls.filter(([, init]) => init?.method === 'DELETE')).toEqual([])
    wrapper.unmount()
  })
})
