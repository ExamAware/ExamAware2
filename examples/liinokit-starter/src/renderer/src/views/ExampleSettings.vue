<template>
  <section class="lk-settings-page">
    <h2>示例配置</h2>
    <div class="lk-card starter-settings-card">
      <TForm :data="formData" label-width="96px">
        <TFormItem label="欢迎语" name="welcomeMessage">
          <TInput v-model="formData.welcomeMessage" placeholder="输入欢迎语" clearable />
        </TFormItem>
        <TFormItem>
          <div class="starter-settings-actions">
            <TButton theme="primary" :loading="saving" @click="save">保存</TButton>
            <TButton variant="outline" @click="reset">恢复当前值</TButton>
          </div>
        </TFormItem>
      </TForm>
      <p v-if="message" class="starter-settings-message" :class="{ 'is-error': isError }">
        {{ message }}
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { reactive, ref, watch } from 'vue';
import {
  Button as TButton,
  Form as TForm,
  FormItem as TFormItem,
  Input as TInput
} from 'tdesign-vue-next';
import { useConfig } from '@liinokit/vue-adapter';

interface ExampleConfig {
  welcomeMessage: string;
}

const { value: example, update } = useConfig<ExampleConfig>('app.example', {
  welcomeMessage: 'Hello LiinoKit'
});
const formData = reactive({ welcomeMessage: example.value.welcomeMessage });
const saving = ref(false);
const message = ref('');
const isError = ref(false);

watch(
  example,
  (next) => {
    formData.welcomeMessage = next.welcomeMessage;
  },
  { immediate: true }
);

const reset = () => {
  formData.welcomeMessage = example.value.welcomeMessage;
  message.value = '';
  isError.value = false;
};

const save = async () => {
  const next = formData.welcomeMessage.trim();
  if (!next) {
    message.value = '欢迎语不能为空';
    isError.value = true;
    return;
  }
  saving.value = true;
  message.value = '';
  isError.value = false;
  try {
    await update({ welcomeMessage: next });
    formData.welcomeMessage = next;
    message.value = '已保存';
  } catch (error) {
    message.value = `保存失败：${error instanceof Error ? error.message : String(error)}`;
    isError.value = true;
  } finally {
    saving.value = false;
  }
};
</script>

<style scoped>
.starter-settings-card {
  padding: 16px;
}

.starter-settings-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.starter-settings-message {
  margin: 8px 0 0;
  color: var(--lk-text-secondary);
  font-size: 12px;
}

.starter-settings-message.is-error {
  color: var(--lk-danger);
}
</style>
