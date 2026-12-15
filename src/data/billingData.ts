import type {
  WifiTierPlan,
} from '../types/aura';

export const WIFI_TIER_PLANS: WifiTierPlan[] = [
  { id: '1-hour', name: '1 Hour', priceKsh: 5, durationLabel: '1 hour', durationHours: 1, downlinkMbps: 30, uplinkMbps: 15, deviceLimit: 1 },
  { id: '2-hour', name: '2 Hours', priceKsh: 8, durationLabel: '2 hours', durationHours: 2, downlinkMbps: 40, uplinkMbps: 20, deviceLimit: 1 },
  { id: '3-hour', name: '3 Hours', priceKsh: 10, durationLabel: '3 hours', durationHours: 3, downlinkMbps: 45, uplinkMbps: 22, deviceLimit: 1 },
  { id: '4-hour', name: '4 Hours', priceKsh: 15, durationLabel: '4 hours', durationHours: 4, downlinkMbps: 60, uplinkMbps: 30, deviceLimit: 1 },
  { id: '6-hour', name: '6 Hours', priceKsh: 18, durationLabel: '6 hours', durationHours: 6, downlinkMbps: 70, uplinkMbps: 35, deviceLimit: 1 },
  { id: '8-hour', name: '8 Hours', priceKsh: 20, durationLabel: '8 hours', durationHours: 8, downlinkMbps: 75, uplinkMbps: 38, deviceLimit: 1 },
  { id: '12-hour', name: '12 Hours', priceKsh: 29, durationLabel: '12 hours', durationHours: 12, downlinkMbps: 80, uplinkMbps: 40, deviceLimit: 2 },
  { id: 'daily', name: '24 Hours', priceKsh: 40, durationLabel: '24 hours', durationHours: 24, downlinkMbps: 100, uplinkMbps: 50, deviceLimit: 3 },
  { id: '2-day', name: '2 Days', priceKsh: 70, durationLabel: '2 days', durationHours: 48, downlinkMbps: 100, uplinkMbps: 50, deviceLimit: 3 },
  { id: '3-day', name: '3 Days', priceKsh: 90, durationLabel: '3 days', durationHours: 72, downlinkMbps: 110, uplinkMbps: 55, deviceLimit: 3 },
  { id: 'weekly', name: '7 Days', priceKsh: 150, durationLabel: '7 days', durationHours: 168, downlinkMbps: 120, uplinkMbps: 60, deviceLimit: 4 },
  { id: '14-day', name: '14 Days', priceKsh: 280, durationLabel: '14 days', durationHours: 336, downlinkMbps: 135, uplinkMbps: 68, deviceLimit: 5 },
  { id: 'monthly', name: '30 Days', priceKsh: 500, durationLabel: '30 days', durationHours: 720, downlinkMbps: 150, uplinkMbps: 75, deviceLimit: 5 },
];
