import { isValidDateString } from "@/lib/validation";

export const nonEmptyTitle = {
  validator: (value: string) => value.trim().length > 0,
  message: "title 은 비어 있을 수 없습니다.",
};

export const dateStringValidator = {
  validator: (value: string) => isValidDateString(value),
  message: (props: { path: string; value: unknown }) =>
    `${props.path} 는 'YYYY-MM-DD' 형식의 유효한 날짜여야 합니다 (입력값: ${String(props.value)}).`,
};
