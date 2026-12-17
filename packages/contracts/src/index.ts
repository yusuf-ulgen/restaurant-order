/**
 * Health check response model matching the ASP.NET Core starter endpoints.
 */
export interface HealthStatusResponse {
  status: 'Healthy' | 'Degraded' | 'Unhealthy';
  timestamp: string;
  service: string;
  version: string;
}
export * from './auth';
export * from './api-client';
export * from './session-refresh';
export * from './restaurant-config';
export * from './catalog';
export * from './food-tags';
export * from './floor';
export * from './customer-orders';
export * from './staff-orders';
export * from './kds';
export * from './billing';
export * from './online-payments';
export * from './printing';
export * from './staff';
export * from './reporting';
export * from './platform';
export * from './order-pricing';
export * from './customization';
export * from './events';
