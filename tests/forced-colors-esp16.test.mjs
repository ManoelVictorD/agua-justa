// Gate ESP-16 (2026-12-22): modo de cores forçadas com borda,
// foco e estado em cores do sistema, sem informação só por fundo.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const ler = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('ESP-16 cores forçadas (forced-colors)', () => {
  it('web/elevacao-a11y.css declara forced-colors com foco visível', () => {
    const css = ler('web/elevacao-a11y.css');
    assert.ok(css.includes('@media (forced-colors: active)'));
    const bloco = css.slice(css.indexOf('@media (forced-colors: active)'));
      assert.ok(bloco.length > 400, 'bloco forced-colors presente e substancial');
      for (const trecho of [
        'border-color: CanvasText', 'background: Canvas', 'color: LinkText',
        'color: ButtonText', 'border: 1px solid ButtonText', ':focus-visible',
        'outline: 3px solid Highlight', '[aria-current]', 'color: GrayText',
        '[class*="selo"]', '[class*="status"]', 'canvas', 'svg',
        'forced-color-adjust: auto',
      ]) {
        assert.ok(bloco.includes(trecho), trecho);
      }
      assert.ok(!css.includes('forced-color-adjust: none'));
  });

  it('web/index.html carrega a folha com forced-colors', () => {
    assert.ok(ler('web/index.html').includes('elevacao-a11y.css'));
  });

});

describe('ESP-20 runbook de operação', () => {
  it('RUNBOOK.md completo, sem travessão e sem URL de canário', () => {
    const rb = ler('RUNBOOK.md');
    for (const secao of ['## Escopo', '## Subida local', '## Publicação',
      '## Saúde e verificação', '## Incidente', '## Rollback',
      '## Contatos e papéis']) {
      assert.ok(rb.includes(secao), secao);
    }
    assert.ok(!rb.includes('\u2014'));
    assert.ok(!rb.toLowerCase().includes('canarytoken'));
  });
});
