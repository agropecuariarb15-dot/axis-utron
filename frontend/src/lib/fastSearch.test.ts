import { describe, expect, it } from 'vitest';
import { extractSearchIntent } from './fastSearch';

describe('fastSearch intent extraction', () => {
  it('extracts Spanish and English search queries cleanly', () => {
    expect(extractSearchIntent('Busca sobre que es la cafeína?')).toBe('que es la cafeína');
    expect(extractSearchIntent('buscar en internet inteligencia artificial')).toBe('inteligencia artificial');
    expect(extractSearchIntent('Investiga acerca de HyperOS 4')).toBe('HyperOS 4');
    expect(extractSearchIntent('Search for Quantum computing')).toBe('Quantum computing');
    expect(extractSearchIntent('noticias de tecnología')).toBe('tecnología');
  });

  it('ignores normal chat messages', () => {
    expect(extractSearchIntent('Hola')).toBeNull();
    expect(extractSearchIntent('Bien y tu')).toBeNull();
    expect(extractSearchIntent('qué hora es')).toBeNull();
  });
});
