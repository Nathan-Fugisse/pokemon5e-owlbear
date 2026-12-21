# Relatório de entrega — Sistema RPG

**Versão:** 1.0.0  
**Stack:** TypeScript, Vite 6, Owlbear Rodeo SDK 3.1.0.

## Implementado

- Estrutura de extensão OBR com action popover principal e popover de janelas holográficas.
- Wrapper SDK, inicialização, leitura de papel/nome dos jogadores, metadados, eventos de party, broadcast, popovers e notificações.
- Estado de campanha e fichas, persistência em metadados, sincronização por broadcast, processamento de comandos/pedidos e histórico limitado; validação do remetente via `connectionId` do evento e papel obtido da party para comandos, solicitações e ACKs.
- Central do Mestre e HUD do jogador organizados por abas.
- Atributos, recursos, perícias D&D 5e em PT-BR, tabela de XP da imagem (100 × N², limite de nível 100, editável pelo Mestre), proficiência por nível, missões, itens/equipamentos, crafting, classes/habilidades, conquistas, janelas, notificações e solicitações.
- Estilos holográficos responsivos com suporte a `prefers-reduced-motion`.
- Manifesto e configuração de hospedagem Vercel; documentação de build e publicação.

## Arquivos principais

`src/store.ts`, `src/gm.ts`, `src/hud.ts`, `src/window.ts`, `src/obr.ts`, `src/config.ts`, `src/types.ts`, `src/util.ts`, `src/styles.css`, `public/manifest.json`, `vercel.json`, `README.md`.

## Validação realizada

- `npm install`: concluído.
- `npm run build`: concluído com sucesso — `tsc --noEmit` e `vite build`.
- Build gerado em `dist/`; manifesto e ícone são copiados a partir de `public/` e a cópia de `dist/manifest.json` foi comparada com a fonte.
- Validação estática da curva XP: 100 linhas; valores da fórmula confirmados (nível atual 1 = 100 XP, 2 = 400 XP, linha 100 = 1.000.000 XP); níveis alcançados em 100 e 400 XP verificados; máximo permanece em 100 mesmo com XP excedente.
- Validação estática do manifesto: JSON válido, versão 1.0.0 igual ao `package.json`, nome/descrição dentro dos limites oficiais.
- Smoke test HTTP do preview local: páginas principal e `/window` servidas; `/manifest.json` respondeu JSON válido.
- Não foram executados testes automatizados nem teste E2E em uma sala OBR real. É necessário verificar permissões, comportamento multi-cliente, late join/reconexão e URLs públicas da Vercel em ambiente Owlbear antes de considerar a implantação operacional.

## Observações

- O build valida compilação e empacotamento, não garante por si só funcionamento de todos os fluxos em clientes Owlbear reais.
- `npm audit --omit=dev` reporta 2 vulnerabilidades moderadas na árvore runtime relacionadas à dependência `uuid` transitiva do SDK Owlbear; o relatório atual indica que não há correção disponível. A aplicação não inclui `uuid` diretamente. Reavaliar quando o SDK publicar atualização compatível.
- Os arquivos entregues não incluem `node_modules` nem credenciais. O ZIP inclui fontes, arquivos de configuração/documentação e `dist/` para instalação/publicação direta.
