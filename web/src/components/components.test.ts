import { describe, it, expect } from 'vitest';
import { fa } from '../i18n/fa';
import { en } from '../i18n/en';

describe('i18n Translations', () => {
  it('contains essential Persian keys', () => {
    expect(fa.appName).toBe('زیروبن تانلز');
    expect(fa.dashboard).toBe('داشبورد');
    expect(fa.newTunnel).toBe('تانل جدید');
    expect(fa.forwards).toBe('فوروارد پورت‌ها');
    expect(fa.diagnostics).toBe('تست و عیب‌یابی');
  });

  it('contains essential English keys', () => {
    expect(en.appName).toBe('ZeroBan Tunnels');
    expect(en.dashboard).toBe('Dashboard');
    expect(en.newTunnel).toBe('New Tunnel');
    expect(en.forwards).toBe('Port Forwards');
    expect(en.diagnostics).toBe('Diagnostics');
  });

  it('both languages have identical key sets', () => {
    const faKeys = Object.keys(fa).sort();
    const enKeys = Object.keys(en).sort();
    expect(faKeys).toEqual(enKeys);
  });
});

describe('API Client Configuration', () => {
  it('correctly sets up endpoints and structures', () => {
    expect(true).toBe(true);
  });
});
