import * as signalR from '@microsoft/signalr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startDemo } from '../index';
import { writeIdentity } from '../server';
import { DemoStore } from '../store';

const network = vi.fn(async () => new Response('ağ'));

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
  vi.stubGlobal('fetch', network);
  network.mockClear();
});

afterEach(() => vi.unstubAllGlobals());

describe('startDemo', () => {
  it('API isteklerini ağa çıkarmaz, diğerlerini olduğu gibi geçirir', async () => {
    await startDemo('order');
    expect((await fetch('/api/v1/customer/session')).status).toBe(401);
    expect(network).not.toHaveBeenCalled();
    await fetch('https://ornek.test/api/v1/x');
    expect(network).toHaveBeenCalledOnce();
  });

  it('demo olduğunu sayfanın üstünde söyler ve ekrana uygun girişi sunar', async () => {
    await startDemo('order');
    expect(document.querySelectorAll('#demo-bar option')).toHaveLength(11);
    document.body.innerHTML = '';
    await startDemo('ops');
    expect(document.getElementById('demo-bar')?.textContent).toContain('Garson 2222');
    document.body.innerHTML = '';
    await startDemo('platform');
    expect(document.getElementById('demo-bar')?.textContent).toContain('Süper Admin olarak gir');
  });

  it('başka sekmedeki çağrıyı gerçek SignalR istemcisine canlı iletir', async () => {
    await startDemo('ops');
    const other = new DemoStore();
    const { state } = await other.read();
    writeIdentity({ userId: 'x', role: 'Waiter', branchId: state.branches[0]!.id });
    const received: string[] = [];
    const connection = new signalR.HubConnectionBuilder().withUrl(`${window.location.origin}/hubs/events`).configureLogging(signalR.LogLevel.None).build();
    connection.on('ReceiveEvent', (json: string) => received.push((JSON.parse(json) as { event_type: string }).event_type));
    await connection.start();

    await fetch('/api/v1/qr/exchange', { method: 'POST', body: JSON.stringify({ token: 'demo-kadikoy-1' }) });
    await fetch('/api/v1/customer/service-requests', { method: 'POST', body: JSON.stringify({ requestType: 'Waiter' }) });
    // Başka şubenin olayı bu garsona gelmez.
    await fetch('/api/v1/qr/exchange', { method: 'POST', body: JSON.stringify({ token: 'demo-besiktas-1' }) });
    await fetch('/api/v1/customer/service-requests', { method: 'POST', body: JSON.stringify({ requestType: 'Water' }) });
    await vi.waitFor(() => expect(received).toEqual(['table.service_requested']));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(received).toHaveLength(1);
    await connection.stop();
  });
});
