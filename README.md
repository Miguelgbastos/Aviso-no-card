# Aviso no card (Tingimento por conversa)

Widget para o Kommo CRM que pinta os cards no kanban de leads de acordo com quem enviou a última mensagem da conversa e com o tempo que passou desde ela. No próprio Kommo o widget aparece com o nome **Tingimento por conversa**.

Versão atual: 1.4.3

## O que o widget faz

- Atua apenas nas páginas de leads (`/leads/`), sobre os cards do kanban.
- Para cada card visível na tela, consulta as conversas (chats) do lead e a data e o autor da última mensagem.
- Só pinta o card quando a conversa está com status `0`.
- Se a última mensagem foi enviada pelo **cliente** e a opção de cliente estiver ativa, o card recebe a cor configurada para o cliente.
- Se a última mensagem foi enviada pelo **operador** e a opção de operador estiver ativa, o card recebe a cor configurada para o operador.
- As **réguas de tempo** podem trocar a cor quando o tempo desde a última mensagem passa de um limite. Cada régua vale para quem enviou a última mensagem (cliente ou operador) e para as etapas escolhidas. Se mais de uma régua se aplicar, vale a de maior tempo.
- As cores são reaplicadas a cada 10 segundos a partir do cache, para que as réguas avancem com o passar do tempo. Os dados das conversas são buscados de novo quando o cache passa de 90 segundos, quando aparece um card ainda sem dados, ao rolar a tela, ao voltar para a aba e em eventos de mudança de página ou de conversa do Kommo.
- As requisições de dados usam a sessão do próprio usuário logado no Kommo. O widget não usa token externo.

## Estrutura do repositório

| Arquivo | Função |
| --- | --- |
| `manifest.json` | Manifesto do widget (versão, locais de exibição, campo de configuração) |
| `script.js` | Lógica do widget: leitura das conversas, pintura dos cards e tela de configuração |
| `style.css` | Estilos da tela de configuração |
| `i18n/pt.json` | Textos do widget em português |
| `images/` | Logos usados pelo Kommo (`logo.png`, `logo_main.png`, `logo_medium.png`, `logo_small.png`, `logo_min.png`) |

## Requisitos

- Uma conta no Kommo com permissão para criar integrações privadas.
- Os arquivos deste repositório compactados em um `.zip`, com os arquivos na raiz do zip (o `manifest.json` precisa ficar na raiz, não dentro de uma pasta).

## Como instalar no Kommo

1. Baixe o código deste repositório (`Code` > `Download ZIP`) ou clone e compacte os arquivos.
2. Se você baixou o ZIP do GitHub, descompacte e compacte de novo apenas o conteúdo (os arquivos devem ficar na raiz do `.zip`). Não inclua arquivos de documentação ou a pasta `.git`.
3. No Kommo, crie uma integração privada e envie o `.zip` como arquivo do widget. O `manifest.json` deste projeto declara `"installation": true`, então o widget tem etapa de instalação.
4. Instale o widget na conta.
5. Abra a configuração do widget. A tela de instalação mostra o link **Abrir configurações do tingimento**, que leva à página de configurações avançadas (`/settings/widgets/<código do widget>/`).

## Configuração

No `manifest.json` há um único campo de configuração, `custom` (tipo `custom`, não obrigatório). Ele guarda a configuração do widget em JSON e é preenchido pela própria tela de configurações avançadas, então não precisa ser editado à mão.

Na tela de configurações avançadas é possível definir:

| Opção | Padrão | Descrição |
| --- | --- | --- |
| Pintar quando a última mensagem for do cliente | Ativo, cor `#ED3535` | Liga ou desliga a pintura e escolhe a cor |
| Funis (cliente) | Nenhum marcado (vale para todos os funis) | Limita a pintura aos funis marcados |
| Pintar quando a última mensagem for do operador | Desativado, cor `#9FE1CB` | Liga ou desliga a pintura e escolhe a cor |
| Funis (operador) | Nenhum marcado (vale para todos os funis) | Limita a pintura aos funis marcados |
| Réguas de tempo | Nenhuma | Lista de regras com nome (opcional), funil, destinatário (Cliente ou Operador), cor, tempo, unidade (`min`, `h` ou `dia`) e etapas do funil escolhido |

O botão **Guardar** salva a configuração na conta. Se o salvamento falhar, a configuração fica guardada no navegador (rascunho local) e a tela avisa para clicar em Guardar de novo.

## Como contribuir

Contribuições são bem-vindas. Leia o [CONTRIBUTING.md](CONTRIBUTING.md) antes de abrir um pull request. Todo pull request é revisado e só pode ser mesclado pelo mantenedor.

## Licença

Este projeto é distribuído sob a licença [MIT](LICENSE).
