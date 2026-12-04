import type { DataSource } from './ports';
import { mockDataSource } from './mock/adapters';
import { httpDataSource } from './http';

/**
 * 화면이 쓰는 데이터 소스.
 * VITE_DATA_SOURCE=http이면 실제 백엔드 API(http 어댑터)를 쓰고, 기본값은 목 어댑터다.
 */
const sourceKind = typeof import.meta !== 'undefined' ? import.meta.env?.VITE_DATA_SOURCE : undefined;

export const data: DataSource = sourceKind === 'http' ? httpDataSource : mockDataSource;

export { DataError } from './ports';
export type { DataSource } from './ports';
export { createHttpDataSource, httpDataSource } from './http';
export { mockDataSource } from './mock/adapters';
