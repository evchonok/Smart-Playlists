<script setup lang="ts">
import ButtonLink from '@/components/ui/ButtonLink.vue';

defineProps<{
  collapsed: boolean;
  draggable?: boolean;
  icon: Icon;
  title: string;
  to: ToProp;
}>();
</script>

<template>
  <li>
    <ButtonLink
      is="nuxt-link"
      class="sidebarLink"
      :draggable
      exactActiveClass="sidebarCurrentLink"
      :icon
      :showText="!collapsed"
      :title
      :to
    >
      {{ title }}
    </ButtonLink>
  </li>
</template>
