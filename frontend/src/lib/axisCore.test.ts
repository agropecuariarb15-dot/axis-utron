import { describe, expect, it } from 'vitest';
import { AXIS_CAPABILITIES_NOTE, classifyAxisIntent, parseInlineAxisAction } from './axisCore';

describe('AXIS Core unified router', () => {
  it('routes 1ms instant navigation and "otra vez" repeats', () => {
    const t0 = 1_000_000;
    expect(classifyAxisIntent('baja un poco', 'auto', false, t0)).toEqual({ kind: 'instant_scroll', direction: 'down' });
    expect(classifyAxisIntent('otra vez', 'auto', false, t0 + 3000)).toEqual({ kind: 'instant_scroll', direction: 'down' });
    expect(classifyAxisIntent('sube', 'auto', false, t0 + 4000)).toEqual({ kind: 'instant_scroll', direction: 'up' });
    expect(classifyAxisIntent('desliza a la izquierda', 'auto', false, t0 + 5000)).toEqual({ kind: 'instant_scroll', direction: 'left' });
  });

  it('automatically routes camera/photo requests to vision without mentioning Pilot', () => {
    expect(classifyAxisIntent('mira esto y dime qué es', 'auto', false)).toEqual({ kind: 'vision', prompt: 'mira esto y dime qué es' });
    expect(classifyAxisIntent('lee este texto con la cámara', 'auto', false)).toEqual({ kind: 'vision', prompt: 'lee este texto con la cámara' });
    expect(classifyAxisIntent('qué ves aquí', 'auto', true)).toEqual({ kind: 'chat', text: 'qué ves aquí' });
  });

  it('routes Guide Mode and HyperOS "how do I" questions to visual guide', () => {
    expect(classifyAxisIntent('toca el botón de brillo', 'guide', false)).toEqual({ kind: 'guide', request: 'toca el botón de brillo' });
    expect(classifyAxisIntent('¿cómo activo el ahorro de batería en HyperOS?', 'auto', false)).toEqual({
      kind: 'guide',
      request: '¿cómo activo el ahorro de batería en HyperOS?',
    });
  });

  it('routes multi-step app actions directly to AXIS hands', () => {
    expect(classifyAxisIntent('abre YouTube y busca música relajante', 'auto', false)).toEqual({
      kind: 'hands',
      request: 'abre YouTube y busca música relajante',
    });
    expect(classifyAxisIntent('envía un whatsapp a María', 'auto', false)).toEqual({
      kind: 'hands',
      request: 'envía un whatsapp a María',
    });
  });

  it('parses inline AXIS capability handoff tags cleanly', () => {
    expect(parseInlineAxisAction('[axis:look]')).toEqual({ kind: 'vision', target: '' });
    expect(parseInlineAxisAction('[axis:act: abre Spotify y pon jazz]')).toEqual({ kind: 'hands', target: 'abre Spotify y pon jazz' });
    expect(parseInlineAxisAction('[axis:guide: señala el botón de Wi-Fi]')).toEqual({ kind: 'guide', target: 'señala el botón de Wi-Fi' });
    expect(parseInlineAxisAction('Hola Eduardo, todo listo.')).toBeNull();
  });

  it('never mentions Pilot or Ultron split personalities in AXIS_CAPABILITIES_NOTE', () => {
    expect(AXIS_CAPABILITIES_NOTE).toContain('AXIS');
    expect(AXIS_CAPABILITIES_NOTE).toContain('Eduardo Pecchio');
    expect(AXIS_CAPABILITIES_NOTE).not.toMatch(/ultron/i);
  });
});
