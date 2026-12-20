# Sistema — Owlbear Rodeo 2.1.0

Extensão holográfica para administração de informações de campanha pelo mestre e exibição na HUD dos participantes.

## Funcionalidades

- Central do mestre para criar, editar e excluir janelas holográficas.
- Publicação de janela por broadcast em tempo real, além de persistência nos metadados da sala.
- Notificações rápidas por broadcast, com duração configurável.
- Destinatários: todos ou participantes selecionados (filtro de exibição, não é privacidade).
- Ficha de personagem: nome, nível, três ocupações, FOR/DES/CON/INT/SAB/CAR, PV, PE, Mana, Esquiva Passiva, Redução de Dano e bônus das 18 perícias, exibindo o atributo vinculado de cada uma.
- Proficiência automática: níveis 1–10 = +2; 11–20 = +3; 21–30 = +4; 31–100 = +5.
- Missões com descrição, objetivos, dificuldade, prazo, recompensas e status.
- Conquistas com descrição e recompensa.
- Condições/efeitos direcionados a um participante.
- Inventário básico: entrega de itens, quantidade, detalhes e notificação individual.
- Histórico dos principais eventos administrativos.
- HUD com janelas arrastáveis, minimizáveis e fecháveis quando permitido.
- Migração automática dos metadados da versão 2.0.x para o esquema 2.1.0.

## Desenvolvimento

Requisitos: Node.js 20.19+ ou 22.12+.

```bash
npm install
npm run check
npm run build
npm run preview
```

A saída é gerada em `dist/`. Publique `dist` na Vercel e cadastre `/manifest.json` no Owlbear Rodeo.

## Observações importantes

- As janelas publicadas são enviadas imediatamente por broadcast e também salvas nos metadados para persistência e sincronização.
- A ficha é atualmente administrada pelo mestre e enviada ao jogador correspondente como uma janela de STATUS. Ela não substitui nem edita automaticamente o arquivo externo da ficha.
- Os bônus de perícia são informados pelo mestre como bônus totais; a extensão registra o vínculo de cada perícia ao atributo, mas não recalcula a ficha original.
- Missões, conquistas e condições geram janelas holográficas e ficam registradas no estado da sala. O status de missão é controlado na Central.
- O histórico armazena os últimos 80 eventos.
- A seleção individual não é privada: metadados de sala podem ser inspecionados pelos participantes. Não use para segredos ou dados confidenciais.
- O limite seguro de estado foi aumentado para 24 KB; se a sala exceder esse limite, a extensão informa o erro em vez de truncar silenciosamente.
- A extensão ainda precisa ser validada em uma sala real do Owlbear Rodeo com mestre e jogadores.
