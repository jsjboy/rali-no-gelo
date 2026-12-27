# Rali no Gelo 3D

Jogo de corrida de rally 3D na neve feito com **Three.js (r160)**, **Web Audio API**, **Font Awesome 6** e backend opcional em **PHP + JSON** para ranking compartilhado.

## Recursos do jogo
- **Tela inicial com nick**: informe o nome do piloto antes de correr, acesse o ranking ou personalize o carro em tempo real.
- **Ranking de pilotos**: ao concluir as 2 voltas, o tempo é registrado e exibido ao lado do nick, ordenado do menor para o maior tempo com destaque na corrida atual.
- **Garagem WRC (personalização ao vivo)**: escolha cor principal, cor dos detalhes (faixas, aerofólio, retrovisores, arcos e cubos), estilo de pintura (`Faixas WRC`, `Faixa Central`, `Bicolor`, `Sólida`) e cor das rodas/aros — vidros mantidos em preto brilhante.
- **Circuito alpino completo**: ~1.177 m por volta com barrancos de neve, lago congelado com reflexo planar, pórtico de largada/chegada com luzes `3-2-1-VAI!`, placas chevron, bandeiras ao vento, ~330 pinheiros de 5 camadas com neve e cordilheira 360° contínua.
- **12 efeitos gráficos configuráveis (`G`)**:
  1. Ruído procedural (`fbm2D` / `ridgedFbm2D`)
  2. Mapa de rugosidade (`roughnessMap`)
  3. Mapa de normais (`normalMap`)
  4. Oclusão de ambiente (`aoMap` + SSAO + sombras de contato)
  5. Céu HDRI (IBL 16-bit HalfFloat)
  6. Sombras suaves (`PCFShadowMap` 2048px)
  7. Reflexo planar (lago congelado + gelo espelhado na largada)
  8. Dispersão de luz (Rayleigh/Mie + SSS na neve)
  9. Luz volumétrica (god rays + faróis)
  10. Desfoque de movimento (reprojeção + radial)
  11. Correção de cor (ACES Filmic + grading alpino)
  12. Brilho HDR (Bloom)

## Controles
- `W` / `↑`: Acelerar
- `S` / `↓`: Frear / Ré
- `A` / `D` ou `←` / `→`: Esterçar
- `Espaço`: Freio de mão (drift)
- `C`: Trocar câmera (Perseguição / Próxima / Capô)
- `R`: Reposicionar na pista
- `M`: Ligar / desligar som
- `G`: Abrir / fechar painel de gráficos

## Como executar
### Com ranking compartilhado (PHP)
- **XAMPP**: inicie o Apache e abra `http://localhost/rali-no-gelo/`.
- **Servidor embutido PHP**:
  ```powershell
  php -S 127.0.0.1:8765 -t c:\xampp\htdocs\rali-no-gelo
  ```
  e acesse `http://127.0.0.1:8765/`.

### No GitHub Pages (hospedagem estática)
O GitHub Pages serve apenas arquivos estáticos e **não executa PHP**. Por isso, quando o jogo detecta um domínio `.github.io` (ou `file://`), ele salva automaticamente o histórico no **`localStorage` do navegador de cada jogador** (sem erros no console).

> Para ter um **ranking global compartilhado entre dispositivos diferentes** no link do GitHub Pages, é necessário conectar um backend/banco na nuvem (como Supabase ou Firebase).
