import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import CbtfAdminPage from '~/pages/admin/cbtf.vue'

const endpoint = '/api/admin/cbtf/reservations'
const fetchReservations = vi.fn()
const toastAdd = vi.fn()

describe('Admin Reservations Log Refresh', () => {
  beforeEach(() => {
    fetchReservations.mockReset()
    toastAdd.mockClear()
    vi.stubGlobal('definePageMeta', vi.fn())
    vi.stubGlobal('useToast', () => ({ add: toastAdd }))
    vi.stubGlobal('useFetch', (url: string, options?: RequestInit) => {
      const data = ref({
        data:
          url === endpoint
            ? [{ id: 'old', studentName: 'Ada Previous' }]
            : url === '/api/admin/cbtf/facility'
              ? [{ id: 'facility', name: 'Testing Center' }]
              : []
      })
      const status = ref('success')
      const error = ref<Error | null>(null)
      const refresh = async () => {
        status.value = 'pending'
        error.value = null
        try {
          data.value = await fetchReservations(url, options)
          status.value = 'success'
        } catch (cause) {
          data.value = { data: [] }
          error.value = cause as Error
          status.value = 'error'
        }
      }
      return { data, status, error, refresh }
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  async function openLog() {
    const wrapper = mount(CbtfAdminPage, {
      global: {
        stubs: {
          BaseFormInput: true,
          UButton: {
            props: ['label', 'loading'],
            template: '<button :disabled="loading">{{ label }}</button>'
          },
          UTable: {
            props: ['data', 'loading', 'globalFilter'],
            template: `
              <table :aria-busy="loading">
                <tbody>
                  <tr v-for="row in data.filter(row => row.studentName.includes(globalFilter))" :key="row.id">
                    <td>{{ row.studentName }}</td>
                  </tr>
                </tbody>
              </table>
            `
          }
        }
      }
    })
    const button = (label: string) => wrapper.findAll('button').find((b) => b.text() === label)!
    await button('Reservations Log').trigger('click')
    return { wrapper, refresh: button('Refresh') }
  }

  it('bypasses the cache and replaces displayed rows while preserving the search', async () => {
    const { wrapper, refresh } = await openLog()
    const search = wrapper.get<HTMLInputElement>('input[placeholder="Search reservations…"]')
    await search.setValue('Ada')
    expect(wrapper.text()).toContain('Ada Previous')

    const response = {
      data: [
        { id: 'new', studentName: 'Ada Updated' },
        { id: 'other', studentName: 'Grace Hopper' }
      ]
    }
    let resolveFetch!: (value: typeof response) => void
    fetchReservations.mockReturnValueOnce(
      new Promise<typeof response>((resolve) => {
        resolveFetch = resolve
      })
    )

    await refresh.trigger('click')
    expect(fetchReservations).toHaveBeenCalledExactlyOnceWith(endpoint, { cache: 'no-store' })
    expect(refresh.attributes('disabled')).toBeDefined()
    expect(wrapper.get('table').attributes('aria-busy')).toBe('true')
    expect(wrapper.text()).toContain('Ada Previous')

    resolveFetch(response)
    await flushPromises()

    expect(refresh.attributes('disabled')).toBeUndefined()
    expect(wrapper.get('table').attributes('aria-busy')).toBe('false')
    expect(search.element.value).toBe('Ada')
    expect(wrapper.text()).toContain('Ada Updated')
    expect(wrapper.text()).not.toContain('Ada Previous')
    expect(wrapper.text()).not.toContain('Grace Hopper')
    wrapper.unmount()
  })

  it('reports a failed refresh and clears loading so it can be retried', async () => {
    const { wrapper, refresh } = await openLog()
    fetchReservations.mockRejectedValueOnce(new Error('Service unavailable'))

    await refresh.trigger('click')
    await flushPromises()

    expect(toastAdd).toHaveBeenCalledWith({
      title: 'Failed to load reservations',
      description: 'Service unavailable',
      color: 'error'
    })
    expect(refresh.attributes('disabled')).toBeUndefined()
    expect(wrapper.text()).toContain('No reservations found.')
    wrapper.unmount()
  })
})
