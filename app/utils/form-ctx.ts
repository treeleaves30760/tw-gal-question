import type { ComputedRef, InjectionKey } from 'vue'
import type { FormField } from '#shared/schema'
import type { ThemePreset } from '#shared/theme'

export interface FileMeta { id: string, name: string, size: number, mime: string, preview?: string }

/** 表單外框提供給每個欄位的東西：主題、上傳、已上傳檔案的資訊 */
export interface FormCtx {
  preset: ComputedRef<ThemePreset>
  canUpload: ComputedRef<boolean>
  files: Record<string, FileMeta>
  upload: (field: FormField, file: File) => Promise<FileMeta>
}
export const FORM_CTX: InjectionKey<FormCtx> = Symbol('gq-form')
