<template>
  <t-button v-if="showButton" size="small" variant="outline" @click="openWin7About">
    打开 Win7 彩蛋（调试）
  </t-button>
</template>

<script setup lang="ts">
const showButton = window.api?.platform?.capabilities?.target !== 'openharmony'

async function openWin7About() {
  try {
    await window.api.windows.openWin7About({ force: true })
  } catch {}
}
</script>
