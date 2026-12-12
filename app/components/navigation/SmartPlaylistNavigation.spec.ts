import { mockNuxtImport } from '@nuxt/test-utils/runtime';
import { mount } from '@vue/test-utils';

import SubNavigationItem from './items/SubNavigationItem.vue';
import SmartPlaylistNavigation from './SmartPlaylistNavigation.vue';

mockNuxtImport('useSmartPlaylist', () => () => ({
  playlists: ref([{ id: 'my playlist', name: 'Recently Added' }]),
}));

describe('SmartPlaylistNavigation', () => {
  it('links to management and the encoded playlist route', () => {
    const wrapper = mount(SmartPlaylistNavigation, {
      props: { collapsed: false },
    });

    expect(
      wrapper
        .findAllComponents(SubNavigationItem)
        .map((item) => item.props('to')),
    ).toEqual(['/smart-playlists', '/smart-playlists/my%20playlist']);
  });

  it('drags a playlist ID through the dedicated queue transfer type', async () => {
    const wrapper = mount(SmartPlaylistNavigation, {
      props: { collapsed: false },
    });
    const transfer = { effectAllowed: 'none', setData: vi.fn() };

    await wrapper.get('a[draggable="true"]').trigger('dragstart', {
      dataTransfer: transfer,
    });

    expect(transfer.effectAllowed).toBe('copy');
    expect(transfer.setData).toHaveBeenCalledWith(
      DATA_TRANSFER_SMART_PLAYLIST_ID,
      'my playlist',
    );
  });
});
