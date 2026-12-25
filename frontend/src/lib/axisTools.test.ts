import { describe, expect, it } from 'vitest';
import { AXIS_AUTONOMOUS_TOOLS_NOTE, describeToolCall, extractToolDirectives, stripToolDirectives } from './axisTools';

describe('axisTools directives', () => {
  it('parses valid tool directives and ignores unknown or malformed ones', () => {
    const reply =
      'Listo, lo programo.\n' +
      '[tool:create_scheduled_task]{"operation":"create","name":"Resumen","instruction":"buscar: noticias IA","schedule_type":"daily","trigger_at_iso":"08:00"}[/tool]\n' +
      '[tool:hack_phone]{"x":1}[/tool]\n' +
      '[tool:web_search_and_scrape]{bad json}[/tool]\n' +
      '[tool:web_search_and_scrape]```json\n{"mode":"search","query":"HyperOS 4"}\n```[/tool]';
    const d = extractToolDirectives(reply);
    expect(d).toHaveLength(2);
    expect(d[0].tool).toBe('create_scheduled_task');
    expect(d[0].args.trigger_at_iso).toBe('08:00');
    expect(d[1]).toEqual({ tool: 'web_search_and_scrape', args: { mode: 'search', query: 'HyperOS 4' } });
  });

  it('caps tool calls at 4 per reply (anti-loop)', () => {
    const one = '[tool:create_or_edit_file]{"operation":"list"}[/tool]';
    expect(extractToolDirectives(one.repeat(7))).toHaveLength(4);
  });

  it('strips complete and still-streaming directives from visible text', () => {
    expect(stripToolDirectives('Hola [tool:device_action]{"category":"open_app"}[/tool] fin')).toBe('Hola  fin');
    expect(stripToolDirectives('Hecho. [tool:web_search_and_scrape]{"mode":"se')).toBe('Hecho. ');
    expect(stripToolDirectives('Hecho. [tool:web_sea')).toBe('Hecho. ');
  });

  it('describes tool calls for approval cards', () => {
    expect(describeToolCall('device_action', { category: 'communication', action: 'send_sms', target: 'Ana' })).toBe(
      'Dispositivo communication/send_sms → Ana',
    );
    expect(describeToolCall('create_or_edit_file', { operation: 'delete', relative_path: 'a.md' })).toBe('Archivo delete: a.md');
  });

  it('prompt note documents all four tools and the untrusted web rule', () => {
    for (const t of ['create_scheduled_task', 'create_or_edit_file', 'web_search_and_scrape', 'device_action']) {
      expect(AXIS_AUTONOMOUS_TOOLS_NOTE).toContain(t);
    }
    expect(AXIS_AUTONOMOUS_TOOLS_NOTE).toContain('NO CONFIABLE');
    expect(AXIS_AUTONOMOUS_TOOLS_NOTE.toLowerCase()).not.toContain('ultron');
  });
});
