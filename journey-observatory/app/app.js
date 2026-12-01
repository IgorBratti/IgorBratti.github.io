/*!
 * Journey Observatory v3.1.1 - front end
 * Operational dashboard for Salesforce Marketing Cloud: journey inventory,
 * email performance, automation runs and alerts.
 *
 * One file, no dependencies. The same script runs in two modes:
 *   demo - GitHub Pages: reads static JSON from /data and shows a demo login.
 *   sfmc - CloudPage: the page has already authenticated the user (AMPscript)
 *          and this script reads the JSON API with the session cookie.
 * The page sets window.JO_CONFIG before loading this file. Interface in
 * English (default) or Brazilian Portuguese (lang: 'pt-BR').
 */
(function () {
  'use strict';

  var CFG = Object.assign({
    mode: 'demo',          // 'demo' | 'sfmc'
    lang: 'en',            // 'en' | 'pt-BR'
    dataPath: '../data/',  // demo: folder with inventory.json, performance.json, automations.json
    apiUrl: '',            // sfmc: URL of the JSON API (?view=\u2026 is appended)
    inventoryParts: 0,     // sfmc: load the inventory in N parallel slices (the API's ?part=0..N-1)
    logoutUrl: '',         // sfmc: URL of the CloudPage (logout is a POST to it)
    user: '',              // sfmc: username printed by the CloudPage
    brand: 'Igor Bank',
    title: 'Journey Observatory',
    tz: 'BRT',
    buLabels: { RTL: 'Retail', CRD: 'Cards', WLT: 'Wealth', ENT: 'Enterprise' },
    // Names shown by the "stale data" alert
    sources: {
      inventory: { de: 'JO_ActivityInventory', automation: 'JO_AUT_Inventory' },
      performance: { de: 'JO_ActivityPerformance', automation: 'JO_AUT_Metrics' },
      automations: { de: 'JO_AutomationRuns', automation: 'JO_AUT_Metrics' }
    }
  }, window.JO_CONFIG || {});

  // Demo only. GitHub Pages has no server, so the demo login is a client-side check
  // against these public values. Production login: sfmc/cloudpage/jo_dashboard.html.
  var DEMO_USER = { username: 'demo.analyst', password: 'IgorBank#Demo2026', name: 'Demo Analyst' };
  var SESSION_KEY = 'jo_demo_session';

  // Alert thresholds. Every rule in computeAlerts() reads from here.
  var RULES = {
    staleDraftDays: 30, draftAlertMaxDays: 90,
    continuousDays: 7,        // an email sending for this long counts as continuous (not a one-off campaign)
    overdueAlertMaxDays: 7,   // automations without runs for longer than this move from Alerts to Cleanup
    versionSprawl: 6,
    silentRunningDays: 7,
    removedFromSourceHours: 48,
    dataStaleHours: 26,
    minSendsForRates: 500,
    deadDomainRate: 0.9,   // a domain where this share of the emails bounces goes to Cleanup
    unsubWarn: 0.005, unsubCrit: 0.008,
    bounceWarn: 0.03, bounceCrit: 0.05,
    failureWindowHours: 24,
    repeatedFailures: 2,
    skippedRuns: 3,
    longRunDays: 7,                                // window for average and longest run
    slowerFactor: 1.5, slowerMinMinutes: 10,       // 7-day average at least 1.5x the rest of the month, and at least 10 min
    queryStepWarnMinutes: 25,                      // a query or script step this long is close to the 30-minute limit
    complaintWarn: 0.001, complaintCrit: 0.003, minComplaints: 3,   // one complaint on a small send is not a pattern
    overdueFactor: 2
  };
  // The page can override any threshold (JO_CONFIG.rules). 0 turns versionSprawl off.
  if (CFG.rules) Object.keys(CFG.rules).forEach(function (k) { RULES[k] = CFG.rules[k]; });

  // -------------------------------------------------------------------------
  // Language
  // -------------------------------------------------------------------------
  var PT_LANG = /^pt/i.test(CFG.lang || '');
  var LOCALE = PT_LANG ? 'pt-BR' : 'en-US';
  var MONTHS = PT_LANG
    ? ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
    : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var WEEKDAYS = PT_LANG
    ? ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 's\u00e1b']
    : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // English text is the key; missing Portuguese entries fall back to English.
  var PT = {
    // shell
    'Journeys': 'Jornadas', 'Performance': 'Performance', 'Automations': 'Automa\u00e7\u00f5es', 'Alerts': 'Alertas',
    'Demo data': 'Dados demo', 'Sign out': 'Sair',
    'Business unit': 'BU', 'All': 'Todas', 'All business units': 'Todas as BUs', '{n} open alerts': '{n} alertas abertos',
    'The API returned only the first rows of: {list}. Raise the page limit in the API or archive old rows.': 'A API devolveu s\u00f3 as primeiras linhas de: {list}. Aumente o limite de p\u00e1ginas da API ou arquive linhas antigas.',
    'inventory': 'invent\u00e1rio', 'performance': 'performance', 'automations': 'automa\u00e7\u00f5es',
    'Loading journeys, metrics and automation runs\u2026': 'Carregando jornadas, m\u00e9tricas e execu\u00e7\u00f5es\u2026',
    'Could not load the data.': 'N\u00e3o foi poss\u00edvel carregar os dados.', 'Try again': 'Tentar de novo',
    'The API returned an error.': 'A API retornou um erro.',
    'Copied': 'Copiado', 'Copy failed': 'N\u00e3o foi poss\u00edvel copiar', 'Copy {label}': 'Copiar {label}',
    'activity key': 'key da atividade', 'object ID': 'object ID',
    // login (demo)
    'Restricted access. Sign in with your team account.': 'Acesso restrito. Entre com a conta do time.',
    'Username': 'Usu\u00e1rio', 'Password': 'Senha', 'Sign in': 'Entrar', 'Invalid username or password.': 'Usu\u00e1rio ou senha inv\u00e1lidos.',
    // shared
    'Clear': 'Limpar', 'Open': 'Abrir', 'Status': 'Status', 'Channel': 'Canal', 'Journey': 'Jornada',
    'Showing {a}\u2013{b} of {n}': 'Mostrando {a}\u2013{b} de {n}', '{n} per page': '{n} por p\u00e1gina', 'Rows per page': 'Linhas por p\u00e1gina',
    'Previous': 'Anterior', 'Next': 'Pr\u00f3xima', 'Page {p} of {n}': 'P\u00e1gina {p} de {n}',
    'Critical': 'Cr\u00edtico', 'Warning': 'Alerta', 'Info': 'Info', '{sev} threshold': 'Limite {sev}',
    '{n} min ago': 'h\u00e1 {n} min', '{n} h ago': 'h\u00e1 {n} h', '{n} days ago': 'h\u00e1 {n} dias',
    // journeys
    'Journey inventory': 'Invent\u00e1rio de jornadas',
    'Journey name': 'Nome da jornada',
    'All statuses': 'Todos os status', 'All channels': 'Todos os canais', 'Export CSV': 'Exportar CSV',
    'Total journeys': 'Total de jornadas', 'Active': 'Ativas',
    'Running, published or finishing': 'Running, Published ou Finishing', 'Stopped': 'Paradas', 'Deleted': 'Exclu\u00eddas', 'Draft / other': 'Rascunho / outros',
    'Ver.': 'Ver.', 'Activities': 'Atividades', 'Channels': 'Canais', 'Created': 'Criada em', 'Published': 'Publicada em', 'Modified': 'Modificada em',
    '{n} version': '{n} vers\u00e3o', '{n} versions': '{n} vers\u00f5es',
    '{n} matching activity': '{n} atividade encontrada', '{n} matching activities': '{n} atividades encontradas',
    'draft v{n} in progress': 'rascunho v{n} em edi\u00e7\u00e3o', '{n} alert': '{n} alerta', '{n} alerts': '{n} alertas',
    'No journeys match these filters.': 'Nenhuma jornada com esses filtros.',
    'Activity': 'Atividade', 'Activity key': 'Key da atividade', 'Object ID': 'Object ID', 'Email sends 30d': 'Envios de e-mail 30d',
    'Open rate': 'Taxa de abertura', 'Click rate': 'Taxa de clique', 'Unsub rate': 'Descadastro',
    'Journey ID': 'Journey ID', 'Version ID': 'Version ID', 'Last seen in source {when}': 'Vista na origem em {when}',
    'Email metrics cover the last 30 days; other channels are not in the tracking Data Views.': 'M\u00e9tricas de e-mail dos \u00faltimos 30 dias; os outros canais n\u00e3o est\u00e3o nas Data Views de tracking.',
    '{n} activities exported': '{n} atividades exportadas',
    // performance
    'Email performance \u00b7 last 30 days': 'Performance de e-mail \u00b7 \u00faltimos 30 dias',
    'Group rows by': 'Agrupar por', 'By email': 'Por e-mail', 'By journey': 'Por jornada',
    'Rates below {n} sends are shown but never flagged. Open rates include machine opens (Apple Mail Privacy Protection), so read them as a trend, not an absolute. Spam complaints only come from providers that report them back (feedback loops); Gmail does not.':
      'Taxas com menos de {n} envios aparecem, mas n\u00e3o s\u00e3o sinalizadas. A taxa de abertura inclui aberturas autom\u00e1ticas (Apple Mail Privacy Protection): leia como tend\u00eancia, n\u00e3o como valor absoluto. Reclama\u00e7\u00f5es de spam s\u00f3 chegam dos provedores que devolvem esse retorno (feedback loop); o Gmail n\u00e3o devolve.',
    'Sends': 'Envios', '{n} emails': '{n} e-mails', '{n} journeys': '{n} jornadas', 'Unique opens / sends': 'Aberturas \u00fanicas / envios',
    'Bounce rate': 'Taxa de bounce', 'Warning at {x}': 'Alerta a partir de {x}', 'Unsubscribe rate': 'Taxa de descadastro',
    'Email': 'E-mail', 'Opens': 'Abertura', 'Click': 'Clique', 'Bounce': 'Bounce', 'Unsub': 'Descad.', 'Last send': '\u00daltimo envio',
    '{n} email': '{n} e-mail', '{n} versions with sends': '{n} vers\u00f5es com envios', '{n} version with sends': '{n} vers\u00e3o com envios',
    'No emails match these filters.': 'Nenhum e-mail com esses filtros.',
    // automations
    'Automation runs \u00b7 last 30 days': 'Execu\u00e7\u00f5es de automa\u00e7\u00f5es \u00b7 \u00faltimos 30 dias',
    'Automation name or key': 'Nome ou key da automa\u00e7\u00e3o', 'All automations': 'Todas as automa\u00e7\u00f5es', 'Failed in 7 days': 'Com falha em 7 dias',
    'Skipped in 7 days': 'Puladas em 7 dias', 'Show': 'Mostrar',
    'Monitored in this view': 'Monitoradas nesta vis\u00e3o', 'Runs': 'Execu\u00e7\u00f5es', 'Last 30 days': '\u00daltimos 30 dias',
    'Success rate': 'Taxa de sucesso', '{n} failed runs': '{n} execu\u00e7\u00f5es com falha', 'Failed \u00b7 24h': 'Falhas \u00b7 24h',
    'Runs with status Error': 'Execu\u00e7\u00f5es com status Error', 'Skipped \u00b7 7d': 'Puladas \u00b7 7d', 'Previous run still active': 'A anterior ainda rodava',
    'Running now': 'Rodando agora', 'At snapshot time': 'No momento dos dados', 'Automation': 'Automa\u00e7\u00e3o', 'Today': 'Hoje', 'Last run': '\u00daltima execu\u00e7\u00e3o',
    'All runs complete': 'Todas completas', 'At least one skipped': 'Ao menos uma pulada', 'At least one failed': 'Ao menos uma falha',
    'Running': 'Rodando', 'No run': 'Sem execu\u00e7\u00e3o',
    '{n} run': '{n} execu\u00e7\u00e3o', '{n} runs': '{n} execu\u00e7\u00f5es', '{n} complete': '{n} completa(s)', '{n} failed': '{n} com falha',
    '{n} skipped': '{n} pulada(s)', '{n} running': '{n} rodando', 'no runs': 'sem execu\u00e7\u00f5es',
    'Schedule': 'Agendamento', 'Avg \u00b7 7d': 'M\u00e9dia \u00b7 7d', 'Max \u00b7 7d': 'M\u00e1x. \u00b7 7d', 'Runs \u00b7 30d': 'Execu\u00e7\u00f5es \u00b7 30d',
    'Failed \u00b7 7d': 'Falhas \u00b7 7d', 'No automations match these filters.': 'Nenhuma automa\u00e7\u00e3o com esses filtros.',
    'Scheduled': 'Agendada', 'Start': 'In\u00edcio', 'End': 'Fim', 'Duration': 'Dura\u00e7\u00e3o', 'Failed step / error': 'Passo com falha / erro',
    'Daily {t}': 'Di\u00e1ria {t}', 'Weekly {d} {t}': 'Semanal {d} {t}', 'Every {n}h': 'A cada {n}h', 'Every {n} days': 'A cada {n} dias', 'Unknown': 'Desconhecido',
    'daily at {t}': 'diariamente \u00e0s {t}', 'weekly on {d} at {t}': 'toda semana ({d}) \u00e0s {t}', 'every {n}h': 'a cada {n}h', 'every {n} days': 'a cada {n} dias',
    // alerts
    'Rules': 'Regras', 'Journey, email or automation': 'Jornada, e-mail ou automa\u00e7\u00e3o',
    'Category': 'Categoria', 'No alerts match these filters.': 'Nenhum alerta com esses filtros.',
    'No alerts. Everything is within thresholds.': 'Nenhum alerta. Tudo dentro dos limites.',
    'Data': 'Dados',
    'Dashboard data is stale': 'Dados do painel desatualizados',
    'Last refresh {when} ({ago}). Check the automation {name}.': '\u00daltima atualiza\u00e7\u00e3o em {when} ({ago}). Verifique a automa\u00e7\u00e3o {name}.',
    'Draft untouched for {n} days': 'Rascunho parado h\u00e1 {n} dias',
    'Version {v} is a draft while version {p} is {s}.': 'A vers\u00e3o {v} \u00e9 um rascunho enquanto a vers\u00e3o {p} est\u00e1 {s}.',
    'Running, but no email sent for {n} days': 'Ativa, mas sem envio de e-mail h\u00e1 {n} dias',
    'Last email sent {when}. ': '\u00daltimo e-mail enviado em {when}. ',
    'It may be worth checking the entry source and its schedule.': 'Vale conferir a fonte de entrada e o agendamento dela.',
    'Unsubscribe rate {r}': 'Taxa de descadastro {r}',
    'Bounce rate {r}': 'Taxa de bounce {r}',
    'Failed in the last 24 hours': 'Falhou nas \u00faltimas 24 horas', ' \u00b7 {n} runs in a row': ' \u00b7 {n} execu\u00e7\u00f5es seguidas',
    'No error details.': 'Sem detalhes do erro.', 'Failed {n} times in 7 days': 'Falhou {n} vezes em 7 dias', 'Last failure {when} \u00b7 ': '\u00daltima falha em {when} \u00b7 ',
    '{n} skipped runs in 7 days': '{n} execu\u00e7\u00f5es puladas em 7 dias',
    'A scheduled run is skipped when the previous one is still running. Schedule: {s}.': 'Uma execu\u00e7\u00e3o agendada \u00e9 pulada quando a anterior ainda est\u00e1 rodando. Agendamento: {s}.',
    'No runs since {when}': 'Sem execu\u00e7\u00f5es desde {when}',
    'It usually runs {s}. It may be paused, or its schedule was changed.': 'Ela costuma rodar {s}. Pode estar pausada ou o agendamento mudou.',
    // rules panel
    '{n}+ versions of one journey': '{n}+ vers\u00f5es da mesma jornada',

    '\u2265 {w} warning, \u2265 {c} critical, min. {n} sends per email, one alert per journey': '\u2265 {w} alerta, \u2265 {c} cr\u00edtico, m\u00edn. {n} envios por e-mail, um alerta por jornada',
    'Automation failure': 'Falha de automa\u00e7\u00e3o', 'critical: any failed run in the last {h}h; warning: {n}+ failed runs in {d} days': 'cr\u00edtico: qualquer falha nas \u00faltimas {h}h; alerta: {n}+ falhas em {d} dias',
    'Skipped runs': 'Execu\u00e7\u00f5es puladas', '{n}+ in {d} days (the run did not start because the previous one was still running)': '{n}+ em {d} dias (a execu\u00e7\u00e3o n\u00e3o come\u00e7ou porque a anterior ainda estava rodando)',
    'Overdue': 'Atrasada',
    'Removed from source': 'Removida da origem', 'the version has been missing from the _Journey Data View for {h}h (probably deleted)': 'a vers\u00e3o sumiu da Data View _Journey h\u00e1 {h}h (provavelmente exclu\u00edda)',
    'Stale data': 'Dados desatualizados', 'a dashboard dataset not refreshed for more than {h}h': 'uma das bases do painel est\u00e1 h\u00e1 mais de {h}h sem atualizar',
    // v2.3
    'Last refresh of each dataset': '\u00daltima atualiza\u00e7\u00e3o de cada conjunto de dados', 'Data refreshed {when} {tz}': 'Dados atualizados em {when} {tz}',
    'No refresh date': 'Sem data de atualiza\u00e7\u00e3o', 'daily summary': 'resumo di\u00e1rio',
    'Activity or key': 'Atividade ou key',
    'activity found in v{n}': 'atividade encontrada na v{n}',
'current': 'atual', 'email sent in 30 days': 'enviou e-mail em 30 dias', 'Version': 'Vers\u00e3o',
    'Loading versions\u2026': 'Carregando vers\u00f5es\u2026', 'Could not load the versions.': 'N\u00e3o foi poss\u00edvel carregar as vers\u00f5es.',
    'Current version v{n} \u00b7 activities': 'Vers\u00e3o atual v{n} \u00b7 atividades', 'Version history': 'Hist\u00f3rico de vers\u00f5es',
    'click a version to see its activities': 'clique numa vers\u00e3o para ver as atividades',
    'No recent email': 'Sem e-mail recente', 'Running journeys with no recent email sent': 'Jornadas ativas sem envio de e-mail recente',
    'No email sent in 30 days, or a one-off campaign that sent its emails in a few days and none in the last {n}. Often a finished campaign left Running. Only email is counted: the journey may still send WhatsApp, SMS or push.': 'Nenhum e-mail enviado em 30 dias, ou campanha pontual que enviou os e-mails em poucos dias e nenhum nos \u00faltimos {n}. Costuma ser campanha encerrada que ficou Running. S\u00f3 e-mail entra nesta conta: a jornada pode continuar enviando WhatsApp, SMS ou push.',
    'Many versions': 'Muitas vers\u00f5es', 'Journeys with many versions': 'Jornadas com muitas vers\u00f5es',
    'Long version chains make reporting and troubleshooting harder. Consider recreating the journey at the next big change.':
      'Muitas vers\u00f5es dificultam relat\u00f3rios e investiga\u00e7\u00e3o de problemas. Considere recriar a jornada na pr\u00f3xima mudan\u00e7a grande.',
    'Versions no longer returned by _Journey': 'Vers\u00f5es que n\u00e3o aparecem mais no _Journey',
    'Probably deleted in Journey Builder. They stay in the dashboard history.': 'Provavelmente exclu\u00eddas no Journey Builder. Continuam no hist\u00f3rico do painel.',
    'Repeated failures in 7 days': 'Falhas repetidas em 7 dias',
    'Automations without recent runs': 'Automa\u00e7\u00f5es sem execu\u00e7\u00e3o recente', 'Bounce rate above the threshold': 'Bounce acima do limite',
    'Unsubscribe rate above the threshold': 'Descadastro acima do limite', 'Journeys that stopped sending email': 'Jornadas que pararam de enviar e-mail',
    'Drafts on top of a running version': 'Rascunhos sobre uma vers\u00e3o ativa',
    ' on weekdays': ' em dias \u00fateis', '(weekdays)': '(dias \u00fateis)',
    'Every automation in the business unit: 30 days at a glance, run details for the last {n} days.':
      'Todas as automa\u00e7\u00f5es da BU: 30 dias num relance e o detalhe das execu\u00e7\u00f5es dos \u00faltimos {n} dias.',
    'Last {a} of {n} runs in the last {d} days.': '\u00daltimas {a} de {n} execu\u00e7\u00f5es dos \u00faltimos {d} dias.',
    'No runs in the last {d} days.': 'Sem execu\u00e7\u00f5es nos \u00faltimos {d} dias.',
    'Inventory cleanup': 'Limpeza do invent\u00e1rio',
    'Not urgent, but they make the inventory and the reports harder to read. Each list opens filtered in its tab.':
      'N\u00e3o \u00e9 urgente, mas deixa o invent\u00e1rio e os relat\u00f3rios mais dif\u00edceis de ler. Cada lista abre j\u00e1 filtrada na aba certa.',
    'See the list': 'Ver a lista', 'Nothing to clean up.': 'Nada para limpar.', 'What each check looks at.': 'O que cada verifica\u00e7\u00e3o olha.',
    'Cleanup': 'Limpeza', 'Not urgent \u00b7 see below': 'N\u00e3o urgente \u00b7 veja abaixo', '{c} critical \u00b7 {w} warning': '{c} cr\u00edtico \u00b7 {w} alerta',
    'Stopped sending email': 'Parou de enviar e-mail',
    'running journey with an email that kept sending for {c}+ days, and no email sent for {n}+ days': 'jornada ativa com um e-mail que vinha enviando por {c}+ dias e est\u00e1 sem envio de e-mail h\u00e1 {n}+ dias',
    'Draft on a running version': 'Rascunho sobre vers\u00e3o ativa',
    'draft untouched for {a} to {b} days on top of a running version': 'rascunho sem altera\u00e7\u00e3o entre {a} e {b} dias sobre uma vers\u00e3o ativa',
    'running journey with emails and no email sent in 30 days, or a campaign that sent everything in a few days and has sent nothing for {n}+ days': 'jornada ativa com e-mails e nenhum e-mail enviado em 30 dias, ou campanha que enviou tudo em poucos dias e est\u00e1 sem envio h\u00e1 {n}+ dias',
    // v2.3.1
    'Every {n} min': 'A cada {n} min',
    'every {n} min': 'a cada {n} min',
    'Stopped automations': 'Automa\u00e7\u00f5es paradas',
    'Automations with no runs for more than {n} days': 'Automa\u00e7\u00f5es sem execu\u00e7\u00e3o h\u00e1 mais de {n} dias',
    'They may have been paused on purpose. They leave the list once the last run is older than 30 days.': 'Podem ter sido pausadas de prop\u00f3sito. Saem da lista quando a \u00faltima execu\u00e7\u00e3o passa de 30 dias.',
    'No runs for {n}+ days': 'Sem execu\u00e7\u00e3o h\u00e1 {n}+ dias',
    'no run for {n}+ days': 'sem execu\u00e7\u00e3o h\u00e1 {n}+ dias',
    'Stopped or paused': 'Stopped ou Paused',
    'Bounce rate up to {r} in {n} emails': 'Taxa de bounce de at\u00e9 {r} em {n} e-mails',
    'Unsubscribe rate up to {r} in {n} emails': 'Taxa de descadastro de at\u00e9 {r} em {n} e-mails',
    ' and {n} more': ' e mais {n}',
    // v2.4
    'other': 'outros',
    'Subject': 'Assunto',
    'From': 'Remetente',
    'To see the contacts, check the _Bounce Data View.': 'Para ver os contatos, consulte a Data View _Bounce.',
    'Mostly block bounces (the receiving server refused the mail). The reason is in the provider answer; to see the contacts, check the _Bounce Data View.': 'Maioria bloqueio (o servidor de destino recusou o e-mail). O motivo est\u00e1 na resposta do provedor; para ver os contatos, consulte a Data View _Bounce.',
    'Mostly hard bounces (the provider answered that the address or the domain does not exist). To see the contacts, check the _Bounce Data View.': 'Maioria hard bounce (o provedor respondeu que o endere\u00e7o ou o dom\u00ednio n\u00e3o existe). Para ver os contatos, consulte a Data View _Bounce.',
    'Mostly soft bounces (temporary failures, such as a full mailbox). To see the contacts, check the _Bounce Data View.': 'Maioria soft bounce (falhas tempor\u00e1rias, como caixa cheia). Para ver os contatos, consulte a Data View _Bounce.',
    'Automations getting slower': 'Automa\u00e7\u00f5es ficando mais lentas',
    'Queries close to the time limit': 'Queries perto do limite de tempo',
    'Spam complaints above the threshold': 'Reclama\u00e7\u00f5es de spam acima do limite',
    '{p}% slower than usual': '{p}% mais lenta que o normal',
    'Average {a} in the last {n} days, against {b} in the rest of the month. Longest run {m}.': 'M\u00e9dia de {a} nos \u00faltimos {n} dias, contra {b} no resto do m\u00eas. Execu\u00e7\u00e3o mais longa: {m}.',
    'Slowest step: {s} ({d}).': 'Passo mais lento: {s} ({d}).',
    '{s} took {d}': '{s} levou {d}',
    'Run of {when}. Query and script activities fail at 30 minutes.': 'Execu\u00e7\u00e3o de {when}. Atividades de query e script falham com 30 minutos.',
    '{x} bounces from {s} sends in 30 days (warning {w}, critical {c}).': '{x} bounces em {s} envios nos \u00faltimos 30 dias (alerta {w}, cr\u00edtico {c}).',
    '{x} bounces from {s} sends in these emails, last 30 days (warning {w}, critical {c}): {list}.': '{x} bounces em {s} envios desses e-mails nos \u00faltimos 30 dias (alerta {w}, cr\u00edtico {c}): {list}.',
    '{x} unsubscribes from {s} sends in 30 days (warning {w}, critical {c}).': '{x} descadastros em {s} envios nos \u00faltimos 30 dias (alerta {w}, cr\u00edtico {c}).',
    '{x} unsubscribes from {s} sends in these emails, last 30 days (warning {w}, critical {c}): {list}.': '{x} descadastros em {s} envios desses e-mails nos \u00faltimos 30 dias (alerta {w}, cr\u00edtico {c}): {list}.',
    'Spam complaint rate {r}': 'Taxa de reclama\u00e7\u00e3o de spam {r}',
    'Spam complaint rate up to {r} in {n} emails': 'Taxa de reclama\u00e7\u00e3o de spam de at\u00e9 {r} em {n} e-mails',
    '{x} spam complaints from {s} sends in 30 days (warning {w}, critical {c}).': '{x} reclama\u00e7\u00f5es de spam em {s} envios nos \u00faltimos 30 dias (alerta {w}, cr\u00edtico {c}).',
    '{x} spam complaints from {s} sends in these emails, last 30 days (warning {w}, critical {c}): {list}.': '{x} reclama\u00e7\u00f5es de spam em {s} envios desses e-mails nos \u00faltimos 30 dias (alerta {w}, cr\u00edtico {c}): {list}.',
    'Spam complaints': 'Reclama\u00e7\u00f5es de spam',
    'Spam': 'Spam',
    '{n} complaint': '{n} reclama\u00e7\u00e3o',
    '{n} complaints': '{n} reclama\u00e7\u00f5es',
    'Slower or near the limit': 'Mais lentas ou perto do limite',
    'Month average {b}': 'M\u00e9dia do m\u00eas {b}',
    'Slowest step': 'Passo mais lento',
    'Average {a} in the last {n} days \u00b7 {b} in the rest of the month.': 'M\u00e9dia de {a} nos \u00faltimos {n} dias \u00b7 {b} no resto do m\u00eas.',
    'Getting slower': 'Ficando mais lenta',
    'the average of the last {d} days is {f}\u00d7 the rest of the month or more, and {m} min or more': 'a m\u00e9dia dos \u00faltimos {d} dias \u00e9 {f}\u00d7 a do resto do m\u00eas ou mais, e passa de {m} min',
    'Query near the limit': 'Query perto do limite',
    'a query or script step took {m} min or more (Marketing Cloud stops it at 30 min)': 'um passo de query ou script levou {m} min ou mais (o Marketing Cloud derruba em 30 min)',
    'no run for more than {f}\u00d7 its usual interval and more than its longest pause of the last week (weekends do not count for weekday-only automations); after {d} days it moves to cleanup': 'sem rodar h\u00e1 mais de {f}\u00d7 o intervalo normal dela e mais que a maior pausa dela na \u00faltima semana (fim de semana n\u00e3o conta para automa\u00e7\u00f5es de dias \u00fateis); depois de {d} dias vai para a Limpeza',
    // v2.4.1
    '\u2265 {w} warning, \u2265 {c} critical, min. {n} sends and {q} complaints per email, one alert per journey': '\u2265 {w} alerta, \u2265 {c} cr\u00edtico, m\u00edn. {n} envios e {q} reclama\u00e7\u00f5es por e-mail, um alerta por jornada',
    // v3.1.1
    'Every journey in its current version, with the version history one click away.': 'Cada jornada na vers\u00e3o atual, com o hist\u00f3rico de vers\u00f5es a um clique.',
    'Email sends and engagement of the journeys. WhatsApp, SMS and push are not counted.': 'Envios e engajamento de e-mail das jornadas. WhatsApp, SMS e push n\u00e3o entram.',
    'The reasons are the bounce category and subcategory recorded by Marketing Cloud.': 'Os motivos s\u00e3o a categoria e a subcategoria de bounce registradas pelo Marketing Cloud.',
    'Times in Bras\u00edlia. Schedules are inferred from the run history.': 'Hor\u00e1rios de Bras\u00edlia. Os agendamentos s\u00e3o deduzidos do hist\u00f3rico de execu\u00e7\u00f5es.',
    'Grouped by rule. Open a group to see each item.': 'Agrupados por regra. Abra um grupo para ver cada item.',
    // v3.1
    'Email performance': 'Performance de e-mail', 'last 30 days': '\u00faltimos 30 dias', 'yesterday': 'ontem', 'last {n} days': '\u00faltimos {n} dias',
    'Last 14 days': '\u00daltimos 14 dias', 'Last 7 days': '\u00daltimos 7 dias', 'Yesterday': 'Ontem', 'Period': 'Per\u00edodo',
    'to': 'a', 'Period: {r}.': 'Per\u00edodo: {r}.', 'Alerts keep looking at 30 days.': 'Os alertas continuam olhando 30 dias.',
    'Opens, clicks and soft bounces of yesterday can still arrive in the coming days, so these numbers tend to go up.':
      'Aberturas, cliques e bounces tempor\u00e1rios de ontem ainda podem chegar nos pr\u00f3ximos dias, ent\u00e3o esses n\u00fameros tendem a subir.',
    'Opens and soft bounces of the last days of the period can still arrive.': 'Aberturas e bounces tempor\u00e1rios dos \u00faltimos dias do per\u00edodo ainda podem chegar.',
    'Loading the daily data\u2026': 'Carregando os dados por dia\u2026',
    'The daily data could not be loaded. Check that the performance-by-day query ran.': 'N\u00e3o foi poss\u00edvel carregar os dados por dia. Confira se a query de performance por dia rodou.',
    'In which domains (30 days)': 'Em quais dom\u00ednios (30 dias)', 'No bounce reasons in this period.': 'Sem motivos de bounce neste per\u00edodo.',
    // v3.0.1
    'Network error': 'Erro de rede',
    // v3.0
    '{n} send': '{n} envio', '{n} sends': '{n} envios',
    'What is causing the bounces': 'O que est\u00e1 causando os bounces', 'open a reason to see the journeys and details': 'abra um motivo para ver as jornadas e os detalhes',
    'Share of the bounces': 'Parcela dos bounces', 'Other reasons': 'Outros motivos', 'In which journeys': 'Em quais jornadas', 'In which domains': 'Em quais dom\u00ednios',
    'About this reason': 'Sobre este motivo:',
    'Example of the provider answer ({d})': 'Exemplo da resposta do provedor ({d})',
'No detail for this reason.': 'Sem detalhe para este motivo.', 'Example of the provider answer': 'Exemplo da resposta do provedor',
    'Where it concentrates': 'Onde se concentra', 'journeys with the most bounces': 'jornadas com mais bounces', '{p} of the sends': '{p} dos envios',
    'Bounce reasons are not loaded for this business unit yet.': 'Os motivos de bounce ainda n\u00e3o foram carregados para esta BU.',
    'No bounce reasons for: {b}. They appear once the bounce query runs in that business unit.': 'Sem motivos de bounce para: {b}. Aparecem quando a query de bounce rodar nessa BU.',
    'The provider answered that the address does not exist. To see the contacts, check the _Bounce Data View.': 'O provedor respondeu que o endere\u00e7o n\u00e3o existe. Para ver os contatos, consulte a Data View _Bounce.',
    'The domain was not found (it may be a typo or a provider that no longer exists). To see the contacts, check the _Bounce Data View.': 'O dom\u00ednio n\u00e3o foi encontrado (pode ser erro de digita\u00e7\u00e3o ou um provedor que n\u00e3o existe mais). Para ver os contatos, consulte a Data View _Bounce.',
    'The provider answered that the inbox is full. When it repeats for the same contact, it is usually an unused account. To see the contacts, check the _Bounce Data View.': 'O provedor respondeu que a caixa de entrada est\u00e1 cheia. Quando se repete no mesmo contato, costuma ser conta sem uso. Para ver os contatos, consulte a Data View _Bounce.',
    'The receiving server refused the mail. The reason is in the provider answer of each domain. To see the contacts, check the _Bounce Data View.': 'O servidor de destino recusou o e-mail. O motivo est\u00e1 na resposta do provedor de cada dom\u00ednio. Para ver os contatos, consulte a Data View _Bounce.',
    'Temporary failure or no answer from the receiving server; Marketing Cloud retries. See the answer of each domain; to see the contacts, check the _Bounce Data View.': 'Falha tempor\u00e1ria ou falta de resposta do servidor de destino; o Marketing Cloud tenta de novo. Veja a resposta de cada dom\u00ednio; para ver os contatos, consulte a Data View _Bounce.',
    'Marketing Cloud did not classify the reason. See the answer of each domain; to see the contacts, check the _Bounce Data View.': 'O Marketing Cloud n\u00e3o classificou o motivo. Veja a resposta de cada dom\u00ednio; para ver os contatos, consulte a Data View _Bounce.',
    '{p} or more of the journey emails sent to these domains in 30 days bounced.': '{p} ou mais dos e-mails de jornada enviados a estes dom\u00ednios em 30 dias voltaram em bounce.',
    // v2.9.1
    'Bounce \u2265 {w}': 'Bounce \u2265 {w}',    '{p}+ of the journey emails sent to the domain bounced (checked for the 40 largest domains and those with 100+ bounces)': '{p}+ dos e-mails de jornada enviados ao dom\u00ednio voltaram (vale para os 40 maiores dom\u00ednios e os com 100+ bounces)',
    // v2.9
    'All senders': 'Todos os remetentes', 'Sender': 'Remetente',
    // v2.8.1
    'Senders: {list}.': 'Remetentes: {list}.',
    // v2.8
    'Reasons': 'Motivos','Other domains': 'Outros dom\u00ednios',
    'Provider blocking': 'Bloqueio do provedor', 'Almost every email bounces': 'Quase todo e-mail volta',
    'Address does not exist': 'Endere\u00e7o n\u00e3o existe', 'Account deactivated': 'Conta desativada', 'Domain does not exist': 'Dom\u00ednio n\u00e3o existe',
    'Mailbox full': 'Caixa de entrada cheia', 'Server did not answer': 'Servidor n\u00e3o respondeu', 'Blocked by the provider': 'Bloqueado pelo provedor',
    'Spam complaint': 'Reclama\u00e7\u00e3o de spam', 'Permanent failure': 'Falha permanente', 'Temporary failure': 'Falha tempor\u00e1ria',
    'Technical failure': 'Falha t\u00e9cnica', 'Reason not given': 'Motivo n\u00e3o informado',
    'Permanent (hard)': 'Permanente (hard)', 'Temporary (soft)': 'Tempor\u00e1rio (soft)', 'Blocking (block)': 'Bloqueio (block)', 'Technical (other)': 'T\u00e9cnico',
    'Not classified': 'N\u00e3o classificado','Main reasons': 'Principais motivos',
    'Main reason: {r} ({p} of the bounces).': 'Principal motivo: {r} ({p} dos bounces).',
    'Provider blocking at a domain': 'Bloqueio de provedor em um dom\u00ednio', '{r} of the emails blocked by {d}': '{r} dos e-mails bloqueados por {d}',
    '{x} block bounces from {s} journey email sends to this domain in 30 days (warning {w}, critical {c}): the receiving server refused the mail.':
      '{x} block bounces em {s} envios de e-mail de jornada para este dom\u00ednio em 30 dias (alerta {w}, cr\u00edtico {c}): o servidor de destino recusou o e-mail.',
    'Provider answer: "{a}".': 'Resposta do provedor: "{a}".',
    'Domains where {p} or more of the emails bounce': 'Dom\u00ednios onde {p} ou mais dos e-mails voltam',
    'the domain refused (block bounce) {w}+ of the journey emails sent to it ({c}+ is critical), min. {n} sends': 'o dom\u00ednio recusou (block bounce) {w}+ dos e-mails de jornada enviados a ele ({c}+ \u00e9 cr\u00edtico), m\u00edn. {n} envios',
    // v2.7
    'By domain': 'Por dom\u00ednio',    '(no domain)': '(sem dom\u00ednio)', 'Reason': 'Motivo','Bounces': 'Bounces','Main reason': 'Principal motivo',
'{n} bounce': '{n} bounce', '{n} bounces': '{n} bounces',



    // v2.6.2
    'Never published': 'Nunca publicadas', 'Journeys never published': 'Jornadas nunca publicadas',
    'The only version is a draft untouched for {n}+ days.': 'A \u00fanica vers\u00e3o \u00e9 um rascunho parado h\u00e1 {n}+ dias.',
    'Forgotten drafts': 'Rascunhos esquecidos', 'Drafts forgotten on top of a published version': 'Rascunhos esquecidos sobre uma vers\u00e3o publicada',
    'A newer version was left as a draft for a long time on top of the version that was published. The list shows the published version and its status (Running, Stopped...); the draft shows under the name.': 'Uma vers\u00e3o mais nova ficou muito tempo como rascunho em cima da vers\u00e3o publicada. A lista mostra a vers\u00e3o publicada e o status dela (Running, Stopped...); o rascunho aparece embaixo do nome.',
    'only version is a draft untouched for {n}+ days': 'a \u00fanica vers\u00e3o \u00e9 um rascunho parado h\u00e1 {n}+ dias',
    'draft on top of a published version, untouched for {n}+ days and not in the alert above': 'rascunho sobre uma vers\u00e3o publicada, parado h\u00e1 {n}+ dias e fora do alerta acima',
    'Only email is counted: WhatsApp, SMS and push sends do not count here.': 'S\u00f3 e-mail entra nesta conta: envios de WhatsApp, SMS e push n\u00e3o entram nesta conta.',
    // v2.6.1
    'All journeys': 'Todas as jornadas', 'With an open alert': 'Com alerta aberto', 'Showing: {x}': 'Mostrando: {x}',
    'Remove this filter': 'Tirar este filtro',
    'Not in inventory': 'N\u00e3o encontrada no invent\u00e1rio',
    'Email not found in any journey version of the inventory, probably a deleted journey': 'E-mail n\u00e3o encontrado em nenhuma vers\u00e3o do invent\u00e1rio, provavelmente de jornada exclu\u00edda',
    // v2.6
    'Journey, email or subject': 'Jornada, e-mail ou assunto',
    'All emails': 'Todos os e-mails',
    'With an alert': 'Com alerta',
    'High bounce': 'Bounce alto',
    'High unsubscribes': 'Descadastro alto',
    'High spam complaints': 'Reclama\u00e7\u00e3o alta',
    'Journey status': 'Status da jornada',






    'older version': 'vers\u00e3o antiga',
    'older version with sends': 'vers\u00e3o antiga com envios',
    'Only versions that sent email in the last 30 days.': 'S\u00f3 aparecem as vers\u00f5es que enviaram e-mail nos \u00faltimos 30 dias.',
    'See this journey in the inventory': 'Ver esta jornada no invent\u00e1rio',
    'View': 'Visualiza\u00e7\u00e3o',
    'Daily grid': 'Grade di\u00e1ria',
    'List': 'Lista',
    'See runs': 'Ver execu\u00e7\u00f5es'
  };

  function t(s, p) {
    var out = PT_LANG && Object.prototype.hasOwnProperty.call(PT, s) ? PT[s] : s;
    if (p) out = out.replace(/\{(\w+)\}/g, function (m, k) { return p[k] != null ? p[k] : m; });
    return out;
  }
  function plural(n, one, many) { return t(n === 1 ? one : many, { n: fmtNum(n) }); }

  var CHANNELS = {
    EMAILV2: { label: 'Email', code: 'EML' },
    WHATSAPPACTIVITY: { label: 'WhatsApp', code: 'WPP' },
    PUSHNOTIFICATIONACTIVITY: { label: 'Push', code: 'PSH' },
    INAPPSYNCACTIVITY: { label: 'In-app', code: 'IAP' },
    SALESCLOUDACTIVITY: { label: 'Sales Cloud', code: 'SFC' },
    SMSSYNC: { label: 'SMS', code: 'SMS' }
  };
  var STATUS_TONE = { running: 'good', published: 'good', finishing: 'info', stopped: 'bad', paused: 'warn', deleted: 'bad', draft: 'neutral' };
  var RUN_TONE = { complete: 'good', error: 'bad', skipped: 'warn', running: 'info' };
  var SEV_ORDER = { critical: 0, warning: 1, info: 2 };
  var HOUR = 3600000, DAY = 24 * HOUR;

  var I = {
    mark: '<svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#c48a1c"/><path d="M8 22a8 8 0 0 1 16 0" fill="none" stroke="#0f3157" stroke-width="3" stroke-linecap="round"/><circle cx="16" cy="22" r="2.6" fill="#0f3157"/><path d="M16 8.5v4.5" stroke="#0f3157" stroke-width="3" stroke-linecap="round"/></svg>',
    search: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    chevron: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
    warning: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 3.5 2.5 20h19L12 3.5z"/><path d="M12 10v4.5M12 17.5v.01"/></svg>',
    critical: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>',
    info: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.5v.01"/></svg>',
    copy: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
    download: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 20h16"/></svg>',
    logout: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4"/></svg>'
  };

  // -------------------------------------------------------------------------
  // Utilities
  // -------------------------------------------------------------------------
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // Escapes and lets long names wrap after _ . - / (SFMC names rarely have spaces).
  function brk(v) { return esc(v).replace(/([_.\-\/])/g, '$1<wbr>'); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // Accepts ISO-like local strings ("2026-11-26T06:12:41") and the format WSProxy
  // returns for Date fields ("11/26/2026 6:12:41 AM"). Values are wall-clock time
  // in Brasilia; they are never shifted by the browser's time zone.
  function parseDate(v) {
    if (!v) return null;
    if (v instanceof Date) return v;
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(v);
    if (m) return new Date(+m[1], m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?/i.exec(v);
    if (m) {
      var h = +(m[4] || 0), ap = (m[7] || '').toUpperCase();
      if (ap === 'PM' && h < 12) h += 12;
      if (ap === 'AM' && h === 12) h = 0;
      return new Date(+m[3], m[1] - 1, +m[2], h, +(m[5] || 0), +(m[6] || 0));
    }
    var d = new Date(v);
    return isNaN(d) ? null : d;
  }
  function fmtDay(d) { return d ? pad(d.getDate()) + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() : ''; }
  function fmtTime(d) { return d ? pad(d.getHours()) + ':' + pad(d.getMinutes()) : ''; }
  function fmtDate(d) { return d ? fmtDay(d) + ', ' + fmtTime(d) : ''; }
  function fmtShort(d) { return d ? pad(d.getDate()) + ' ' + MONTHS[d.getMonth()] : ''; }
  function isoDay(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function fmtNum(n) { return n == null ? '' : Number(n).toLocaleString(LOCALE); }
  function fmtPct(r, digits) {
    if (r == null || isNaN(r)) return '\u2014';
    var s = (r * 100).toFixed(digits == null ? 1 : digits) + '%';
    return PT_LANG ? s.replace('.', ',') : s;
  }
  function fmtDuration(s) {
    if (s == null || isNaN(s)) return '\u2014';
    s = Math.round(s);
    if (s < 60) return s + 's';
    var m = Math.floor(s / 60), r = s % 60;
    if (m < 60) return m + 'm ' + pad(r) + 's';
    return Math.floor(m / 60) + 'h ' + pad(m % 60) + 'm';
  }
  function ago(d, now) {
    if (!d) return '';
    var h = (now - d) / HOUR;
    if (h < 1) return t('{n} min ago', { n: Math.max(1, Math.round(h * 60)) });
    if (h < 48) return t('{n} h ago', { n: Math.round(h) });
    return t('{n} days ago', { n: Math.round(h / 24) });
  }
  function startOfDay(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()); }
  function maxDate(a, b) { return !a ? b : !b ? a : (a > b ? a : b); }
  function lc(s) { return String(s || '').toLowerCase(); }
  function median(arr) {
    if (!arr.length) return null;
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(s.length / 2);
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  }
  function debounce(fn, ms) {
    var tm;
    return function () { clearTimeout(tm); tm = setTimeout(fn, ms); };
  }
  function cmp(a, b) {
    if (a == null && b == null) return 0;
    if (a == null) return 1;   // empty values always last
    if (b == null) return -1;
    if (a instanceof Date) a = a.getTime();
    if (b instanceof Date) b = b.getTime();
    if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b, LOCALE, { numeric: true, sensitivity: 'base' });
    return a < b ? -1 : a > b ? 1 : 0;
  }
  function sortBy(list, getter, dir) {
    return list.slice().sort(function (x, y) {
      var a = getter(x), b = getter(y);
      if (a == null || b == null) return cmp(a, b);
      return cmp(a, b) * dir;
    });
  }
  function ratio(a, b) { return b > 0 ? a / b : null; }
  function buOf(r) { return r.BusinessUnit || r.BU || '\u2014'; }
  function buLabel(bu) { return (CFG.buLabels && CFG.buLabels[bu]) || bu; }

  var store = (function () {
    var mem = {};
    return {
      get: function (k) { try { return window.sessionStorage.getItem(k); } catch (e) { return mem[k] || null; } },
      set: function (k, v) { try { window.sessionStorage.setItem(k, v); } catch (e) { mem[k] = v; } },
      del: function (k) { try { window.sessionStorage.removeItem(k); } catch (e) { delete mem[k]; } }
    };
  })();

  // -------------------------------------------------------------------------
  // Data source adapter: the only part that knows where the data comes from
  // -------------------------------------------------------------------------
  // Large views come in chunks: the API answers what it read within its time budget plus a
  // "next" token, and this function keeps asking until the view is complete.
  // Marketing Cloud answers 429 (too many requests) when a page fires too many calls at once:
  // at most CFG.maxParallel requests run together, and a 429/503 is retried after a short pause.
  var MAX_PARALLEL = +CFG.maxParallel || 5, active = 0, waiting = [];
  function pump() { while (waiting.length && active < MAX_PARALLEL) waiting.shift()(); }
  function throttled(fn) {
    return new Promise(function (resolve, reject) {
      waiting.push(function () {
        active++;
        fn().then(function (v) { active--; pump(); resolve(v); }, function (e) { active--; pump(); reject(e); });
      });
      pump();
    });
  }
  function getJson(u, tries) {
    return throttled(function () {
      return fetch(u, { credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' } }).then(function (res) {
        if ((res.status === 429 || res.status === 503) && tries < 4) return { retry: true };
        if (!res.ok) { var e = new Error('HTTP ' + res.status); e.code = 'HTTP_' + res.status; throw e; }
        return res.json();
      });
    }).then(function (json) {
      if (!json || !json.retry) return json;
      return new Promise(function (r) { setTimeout(r, 1000 * Math.pow(2, tries) + Math.random() * 500); }).then(function () { return getJson(u, tries + 1); });
    });
  }

  function fetchView(view, onProgress, params) {
    var acc = null, calls = 0, qs = '';
    Object.keys(params || {}).forEach(function (k) { qs += '&' + k + '=' + encodeURIComponent(params[k]); });
    function url(next) {
      if (CFG.mode !== 'sfmc') return CFG.dataPath + view + '.json';
      return CFG.apiUrl + (CFG.apiUrl.indexOf('?') >= 0 ? '&' : '?') + 'view=' + encodeURIComponent(view) + qs +
        (next ? '&next=' + encodeURIComponent(next) : '');
    }
    function step(next) {
      calls++;
      return getJson(url(next), 0)
        .then(function (json) {
          if (!json || json.status !== 'success') {
            var e = new Error((json && json.message) || t('The API returned an error.'));
            e.code = (json && json.code) || 'API_ERROR';
            throw e;
          }
          // Compact format from the API: { cols: [...], rows: [[...], ...] }
          if (!json.data && json.cols && json.rows) {
            json.data = json.rows.map(function (r) {
              var o = {};
              for (var i = 0; i < json.cols.length; i++) o[json.cols[i]] = r[i];
              return o;
            });
            json.rows = null;
          }
          if (!acc) acc = json;
          else { for (var i = 0; i < json.data.length; i++) acc.data.push(json.data[i]); acc.truncated = json.truncated; }
          if (onProgress) onProgress(acc.data.length);
          if (CFG.mode === 'sfmc' && json.next && calls < 60) return step(json.next);
          if (json.next) acc.truncated = true;
          return acc;
        });
    }
    return step('');
  }

  // Loads everything the dashboard needs, in parallel.
  // sfmc: the inventory holds only the versions the dashboard shows first (current, draft on top,
  //       versions still sending) and comes in CFG.inventoryParts slices; automation runs cover
  //       7 days and the 30-day picture comes from the daily summary.
  // demo: the static files hold everything (all versions, 30 days of runs).
  function loadAll(onProgress) {
    var sfmc = CFG.mode === 'sfmc', parts = sfmc ? (+CFG.inventoryParts || 0) : 0, counts = {};
    function track(key) {
      return function (n) {
        counts[key] = n;
        var tot = {};
        Object.keys(counts).forEach(function (k) { var l = k.split(':')[0]; tot[l] = (tot[l] || 0) + counts[k]; });
        if (onProgress) onProgress(tot);
      };
    }
    var slow = [
      fetchView('automations', track('automations')),
      sfmc ? fetchView('automation_days', track('days')) : Promise.resolve(null),
      fetchView('performance', track('performance')),
      fetchView('bounce_domains').catch(function () { return null; })
    ];
    var inv;
    if (parts) {
      var reqs = [];
      for (var i = 0; i < parts; i++) reqs.push(fetchView('inventory', track('inventory:' + i), { part: i }));
      inv = Promise.all(reqs).then(function (list) {
        var all = list[0];
        for (var j = 1; j < list.length; j++) { all.data = all.data.concat(list[j].data); all.truncated = all.truncated || list[j].truncated; }
        return all;
      });
    } else {
      inv = fetchView('inventory', track('inventory'));
    }
    return Promise.all([inv, slow[2], slow[0], slow[1], slow[3]]);
  }

  // Full version history of one journey. demo: already in memory. sfmc: one request, cached.
  function loadHistory(id) {
    if (!id || D.history[id]) return;
    if (D.full) { D.history[id] = { state: 'ok', list: D.byJourney[id] || [] }; return; }
    D.history[id] = { state: 'loading', list: [] };
    fetchView('versions', null, { journey: id }).then(function (res) {
      D.history[id] = { state: 'ok', list: versionsFromRows(res.data) };
      renderResults();
    }, function () {
      D.history[id] = { state: 'error', list: [] };
      renderResults();
    });
  }

  // -------------------------------------------------------------------------
  // Model
  // -------------------------------------------------------------------------
  var D = null;

  function versionsFromRows(rows) {
    var byVersion = {}, list = [];
    rows.forEach(function (r) {
      var v = byVersion[r.VersionID];
      if (!v) {
        v = byVersion[r.VersionID] = {
          id: r.VersionID, journeyId: r.JourneyID, name: r.JourneyName, version: +r.VersionNumber,
          status: r.JourneyStatus || 'Unknown', bu: buOf(r),
          created: parseDate(r.JourneyCreatedDate), published: parseDate(r.LastPublishedDate),
          modified: parseDate(r.ModifiedDate), lastSeen: null, activities: [],
          countHint: r.VersionCount != null && r.VersionCount !== '' ? +r.VersionCount : 0,
          firstCreated: parseDate(r.FirstCreatedDate)
        };
        list.push(v);
      }
      v.lastSeen = maxDate(v.lastSeen, parseDate(r.LastSeenDate));
      v.activities.push(r);
    });
    return list;
  }
  function jk(v) { return v.journeyId || v.name; }
  function num(v) { return v == null || v === '' ? null : +v; }

  function byBounces(a, b) { return b.bounces - a.bounces; }
  function senderLabel(p) { return ((p.fromName || '') + (p.fromEmail ? ' <' + p.fromEmail + '>' : '')).trim(); }
  function sumBounces(list) { return list.reduce(function (a, r) { return a + r.bounces; }, 0); }
  function bounceReasonOf(r) {
    return { cat: r.BounceCategory || '-', sub: r.BounceSubcategory || '-', code: r.SMTPCode || '-', bounces: +r.Bounces || 0, reason: maskEmails(r.SMTPBounceReason || '') };
  }
  // Provider answers often carry the recipient address: keep only the domain
  function maskEmails(s) { return String(s).replace(/[A-Za-z0-9._%+\-]+@([A-Za-z0-9\-]+(\.[A-Za-z0-9\-]+)+)/g, '***@$1'); }
  // Domains summed over the sender picked in the filter ('' = every sender)
  function buildDomains(m, sender) {
    var by = {}, list = [], acc = {};
    m.domainParts.forEach(function (x) {
      if (sender && x.sender !== sender) return;
      var k = x.bu + '|' + x.domain, d = by[k];
      if (!d) {
        d = by[k] = { key: k, bu: x.bu, domain: x.domain, others: x.domain === '(others)', sends: 0, bounces: 0, hard: null, soft: null, block: null, reasons: [], emails: [] };
        list.push(d);
      }
      d.sends += x.sends; d.bounces += x.bounces;
      ['hard', 'soft', 'block'].forEach(function (c) { if (x[c] != null) d[c] = (d[c] || 0) + x[c]; });
    });
    m.domainReasons.forEach(function (r) {
      if (r.domain === '*' || (sender && r.sender !== sender)) return;
      var d = by[r.bu + '|' + r.domain];
      if (!d) return;
      var k = d.key + '|' + r.cat + '|' + r.sub + '|' + r.code, a = acc[k];
      if (!a) { a = acc[k] = { cat: r.cat, sub: r.sub, code: r.code, bounces: 0, reason: r.reason }; d.reasons.push(a); }
      a.bounces += r.bounces;
    });
    m.domainEmails.forEach(function (e) {
      var d = by[e.bu + '|' + e.domain];
      if (!d || (sender && (!e.perf || e.perf.fromEmail !== sender))) return;
      d.emails.push(e);
    });
    list.forEach(function (d) {
      decorateDomain(d);
      d.reasons.sort(byBounces); d.emails.sort(byBounces);
      d.top = d.reasons[0] || null;
      d.topShare = d.top ? d.top.bounces / Math.max(d.bounces, sumBounces(d.reasons)) : null;
    });
    return list;
  }
  function decorateDomain(d) {
    // The list already holds only the big domains, so the view flags any rate above the limit;
    // the alert still needs the usual minimum of sends.
    var real = !d.others && d.domain !== '(none)' && d.sends > 0;
    d.bounceRate = ratio(d.bounces, d.sends);
    d.blockRate = ratio(d.block || 0, d.sends);
    d.bounceSev = real ? severity(d.bounceRate, RULES.bounceWarn, RULES.bounceCrit) : null;
    d.blockSev = real ? severity(d.blockRate, RULES.bounceWarn, RULES.bounceCrit) : null;
    d.blockAlert = d.blockSev && d.sends >= RULES.minSendsForRates ? d.blockSev : null;
    d.dead = real && d.bounceRate >= RULES.deadDomainRate;
  }
  // Reasons of several emails summed by category, subcategory and SMTP code
  function mergeReasons(rows) {
    var acc = {};
    rows.forEach(function (p) {
      (p.reasons || []).forEach(function (r) {
        var k = r.cat + '|' + r.sub + '|' + r.code, a = acc[k] || (acc[k] = { cat: r.cat, sub: r.sub, code: r.code, bounces: 0, reason: r.reason });
        a.bounces += r.bounces;
      });
    });
    return Object.keys(acc).map(function (k) { return acc[k]; }).sort(byBounces);
  }
  // Salesforce bounce classification in plain words (category and subcategory as they come; nothing inferred)
  var BOUNCE_SUB = { 'user unknown': 'Address does not exist', 'inactive account': 'Account deactivated', 'domain unknown': 'Domain does not exist',
    'mailbox full': 'Mailbox full', 'server too busy': 'Server did not answer', 'network error': 'Network error', 'blocked': 'Blocked by the provider', 'complaint': 'Spam complaint' };
  var BOUNCE_CAT = { 'hard bounce': 'Permanent (hard)', 'soft bounce': 'Temporary (soft)', 'block bounce': 'Blocking (block)', 'technical/other bounce': 'Technical (other)', 'unknown bounce': 'Not classified' };
  function bounceCatLabel(c) {
    var k = BOUNCE_CAT[lc(c)] || (/^hard/i.test(c) ? 'Permanent (hard)' : /^soft/i.test(c) ? 'Temporary (soft)' : /^block/i.test(c) ? 'Blocking (block)' : /^tech/i.test(c) ? 'Technical (other)' : null);
    return k ? t(k) : (c && c !== '-' ? c : t('Not classified'));
  }
  function reasonLabel(r) {
    var k = BOUNCE_SUB[lc(r.sub)];
    if (k) return t(k);
    var c = lc(r.cat);
    return t(/^block/.test(c) ? 'Blocked by the provider' : /^hard/.test(c) ? 'Permanent failure' : /^soft/.test(c) ? 'Temporary failure' : /^tech/.test(c) ? 'Technical failure' : 'Reason not given');
  }
  function reasonsShort(list, total) {
    var den = Math.max(total || 0, sumBounces(list));
    return list.slice(0, 3).map(function (r) { return reasonLabel(r) + ' ' + fmtPct(ratio(r.bounces, den), 0); }).join(' \u00b7 ');
  }
  function senderList(emails) {
    var seen = {}, list = [];
    emails.forEach(function (e) { var s = e.perf ? senderLabel(e.perf) : ''; if (s && !seen[s]) { seen[s] = 1; list.push(s); } });
    return list.length ? ' ' + t('Senders: {list}.', { list: list.slice(0, 3).join(', ') + (list.length > 3 ? t(' and {n} more', { n: list.length - 3 }) : '') }) : '';
  }
  function mainReasonText(rows, total) {
    var rs = mergeReasons(rows);
    if (!rs.length) return '';
    return ' ' + t('Main reason: {r} ({p} of the bounces).', { r: reasonLabel(rs[0]), p: fmtPct(ratio(rs[0].bounces, Math.max(total, sumBounces(rs))), 0) });
  }

  function buildModel(inv, perf, auto, autoDays, dom) {
    var now = parseDate(inv.generatedAt) || new Date();
    var m = {
      now: now,
      generatedAt: now,
      full: CFG.mode !== 'sfmc',
      truncated: [['inventory', inv], ['performance', perf], ['automations', auto]]
        .filter(function (x) { return x[1].truncated; }).map(function (x) { return x[0]; }),
      versions: [], latest: [], tops: [], byJourney: {}, history: {},
      perfRows: [], perfByObj: {}, perfByJourney: {}, automations: [], alerts: [], cleanup: [], flags: {}, alertsByJourney: {}, bus: [],
      refreshed: {}, refreshedByBu: { inventory: {}, performance: {}, automations: {} },
      extras: { categories: false, complaints: false, steps: false, domains: false },
      domains: [], domainParts: [], domainReasons: [], domainEmails: []
    };
    function stamp(dataset, bu, d) {
      if (!d) return;
      m.refreshed[dataset] = maxDate(m.refreshed[dataset], d);
      m.refreshedByBu[dataset][bu] = maxDate(m.refreshedByBu[dataset][bu], d);
    }

    // Inventory: one row per version x activity -> versions with activities
    var buSet = {};
    m.versions = versionsFromRows(inv.data);
    m.versions.forEach(function (v) { stamp('inventory', v.bu, v.lastSeen); buSet[v.bu] = true; });
    m.versions.forEach(function (v) { (m.byJourney[jk(v)] = m.byJourney[jk(v)] || []).push(v); });
    Object.keys(m.byJourney).forEach(function (id) {
      var list = m.byJourney[id].sort(function (a, b) { return a.version - b.version; });
      var count = list.length, first = null;
      list.forEach(function (v) {
        count = Math.max(count, v.countHint);
        var c = v.firstCreated || v.created;
        if (c && (!first || c < first)) first = c;
      });
      list.forEach(function (v, i) { v.versionCount = count; v.journeyCreated = first; v.previous = list[i - 1] || null; });
      var top = list[list.length - 1], live = null, open = null;
      for (var i = list.length - 1; i >= 0; i--) {
        var st = lc(list[i].status);
        if (!open && st !== 'deleted') open = list[i];
        if (st !== 'draft' && st !== 'deleted') { live = list[i]; break; }
      }
      // "Current version" = what runs now: the newest version that is neither a draft nor deleted.
      // A newer draft on top shows as "draft vN in progress". With no such version: the newest
      // draft (never published); only when every version was deleted, the newest deleted one.
      var current = live || open || top, head = open || top;
      current.pendingDraft = head !== current && lc(head.status) === 'draft' ? head : null;
      head.live = live;
      m.latest.push(current);
      m.tops.push(head);
    });

    // Performance joined to the inventory by JourneyActivityObjectID
    var curByJourney = {};
    m.latest.forEach(function (v) { curByJourney[jk(v)] = v; });
    var actByObj = {};
    m.versions.forEach(function (v) {
      v.activities.forEach(function (a) { if (a.JourneyActivityObjectID) actByObj[a.JourneyActivityObjectID] = { a: a, v: v }; });
    });
    perf.data.forEach(function (p) {
      var link = actByObj[p.JourneyActivityObjectID];
      var row = {
        obj: p.JourneyActivityObjectID,
        bu: (p.BusinessUnit || p.BU) || (link && link.v.bu) || '\u2014',
        journey: link ? link.v.name : '(\u2014)',
        journeyId: link ? jk(link.v) : null,
        version: link ? link.v.version : null,
        status: link ? link.v.status : 'Unknown',
        activity: link ? link.a.ActivityName : p.JourneyActivityObjectID,
        sends: +p.Sends || 0, opens: +p.UniqueOpens || 0, clicks: +p.UniqueClicks || 0,
        bounces: +p.Bounces || 0, unsubs: +p.Unsubscribes || 0, complaints: +p.Complaints || 0,
        hard: num(p.HardBounces), soft: num(p.SoftBounces), block: num(p.BlockBounces),
        emailName: p.EmailName || '', subject: p.EmailSubject || '', fromName: p.FromName || '', fromEmail: p.FromEmail || '',
        firstSend: parseDate(p.FirstSendDate), lastSend: parseDate(p.LastSendDate)
      };
      if (row.hard != null) m.extras.categories = true;
      if (p.Complaints != null && p.Complaints !== '') m.extras.complaints = true;
      stamp('performance', row.bu, parseDate(p.RefreshedDate));
      var curV = row.journeyId ? curByJourney[row.journeyId] : null;
      row.journeyStatus = curV ? curV.status : row.status;
      row.isOld = !!(curV && row.version != null && row.version !== curV.version);
      decorateRates(row);
      m.perfRows.push(row);
      m.perfByObj[row.obj] = row;
      if (row.journeyId) {
        var pj = m.perfByJourney[row.journeyId] || (m.perfByJourney[row.journeyId] = { last: null, span: 0 });
        pj.last = maxDate(pj.last, row.lastSend || now);
        if (row.firstSend && row.lastSend) pj.span = Math.max(pj.span, row.lastSend - row.firstSend);
      }
    });

    // Automations: detailed runs (7 days in sfmc, 30 in the demo) + one summary row per day
    var byAuto = {};
    function autoOf(bu, name, key) {
      var k = bu + '|' + name;
      return byAuto[k] || (byAuto[k] = { name: name, key: key, bu: bu, runs: [], days: {} });
    }
    auto.data.forEach(function (r) {
      var run = {
        id: r.AutomationInstanceID, name: r.AutomationName, key: r.AutomationCustomerKey, bu: buOf(r),
        status: r.RunStatus || 'Unknown', sched: parseDate(r.ScheduledTime), start: parseDate(r.StartTime),
        end: parseDate(r.EndTime), dur: num(r.DurationSeconds), step: r.FailedActivity || '', error: r.ErrorDetails || '',
        slowStep: r.SlowestActivity || '', slowSec: num(r.SlowestActivitySeconds), qStep: r.LongestQueryActivity || '', qSec: num(r.LongestQuerySeconds)
      };
      if (r.SlowestActivity != null) m.extras.steps = true;
      stamp('automations', run.bu, parseDate(r.RefreshedDate));
      autoOf(run.bu, run.name, run.key).runs.push(run);
      buSet[run.bu] = true;
    });
    m.runsWindowDays = autoDays ? 7 : 30;
    if (autoDays) {
      autoDays.data.forEach(function (r) {
        var bu = buOf(r), d = parseDate(r.RunDate);
        if (!d) return;
        autoOf(bu, r.AutomationName, r.AutomationCustomerKey).days[isoDay(d)] = {
          runs: +r.Runs || 0, complete: +r.Completed || 0, error: +r.Errors || 0, skipped: +r.Skipped || 0, running: +r.Running || 0,
          avg: num(r.AvgDurationSeconds), max: num(r.MaxDurationSeconds), lastSched: parseDate(r.LastScheduled), lastStatus: r.LastStatus || ''
        };
        stamp('automations', bu, parseDate(r.RefreshedDate));
        buSet[bu] = true;
      });
    }
    Object.keys(byAuto).forEach(function (k) {
      var a = byAuto[k], derived = daysFromRuns(a.runs);
      Object.keys(derived).forEach(function (d) { if (!a.days[d]) a.days[d] = derived[d]; });
      m.automations.push(summarizeAutomation(a, m.refreshedByBu.automations[a.bu] || now));
    });

    // Bounce data (optional view). D = domain x sender ('(others)' = the rest summed), J = email inside a domain,
    // R = reason per domain and sender (Domain '*' = all domains), E = reason per email
    if (dom && dom.data) {
      var eByObj = {};
      dom.data.forEach(function (r) {
        var bu = buOf(r), type = r.RowType;
        if (type === 'D') {
          m.domainParts.push({ bu: bu, domain: r.Domain, sender: r.FromEmail || '', sends: +r.Sends || 0, bounces: +r.Bounces || 0,
            hard: num(r.HardBounces), soft: num(r.SoftBounces), block: num(r.BlockBounces) });
        } else if (type === 'R') {
          var x = bounceReasonOf(r); x.bu = bu; x.domain = r.Domain; x.sender = r.FromEmail || '';
          m.domainReasons.push(x);
        } else if (type === 'J') {
          var e = { bu: bu, domain: r.Domain, obj: r.JourneyActivityObjectID, sends: +r.Sends || 0, bounces: +r.Bounces || 0,
            hard: num(r.HardBounces), soft: num(r.SoftBounces), block: num(r.BlockBounces) };
          e.perf = m.perfByObj[e.obj] || null;
          e.bounceRate = ratio(e.bounces, e.sends);
          m.domainEmails.push(e);
        } else if (type === 'E' && r.JourneyActivityObjectID) {
          (eByObj[r.JourneyActivityObjectID] = eByObj[r.JourneyActivityObjectID] || []).push(bounceReasonOf(r));
        }
      });
      m.perfRows.forEach(function (p) { if (eByObj[p.obj]) p.reasons = eByObj[p.obj].sort(byBounces); });
      m.domains = buildDomains(m, '');
      m.extras.domains = m.domains.length > 0;
    }

    m.bus = Object.keys(buSet).sort();
    computeAlerts(m);
    return m;
  }

  function daysFromRuns(runs) {
    var days = {};
    runs.forEach(function (r) {
      if (!r.sched) return;
      var k = isoDay(r.sched), d = days[k] || (days[k] = { runs: 0, complete: 0, error: 0, skipped: 0, running: 0, avg: null, max: null, lastSched: null, lastStatus: '', durs: [] });
      d.runs++;
      var s = lc(r.status);
      if (s === 'complete') { d.complete++; if (r.dur != null) d.durs.push(r.dur); }
      else if (s === 'error') d.error++;
      else if (s === 'skipped') d.skipped++;
      else if (s === 'running') d.running++;
      if (!d.lastSched || r.sched > d.lastSched) { d.lastSched = r.sched; d.lastStatus = r.status; }
    });
    Object.keys(days).forEach(function (k) {
      var d = days[k];
      if (d.durs.length) { d.avg = d.durs.reduce(function (s, x) { return s + x; }, 0) / d.durs.length; d.max = Math.max.apply(null, d.durs); }
      delete d.durs;
    });
    return days;
  }

  function decorateRates(row) {
    row.openRate = ratio(row.opens, row.sends);
    row.clickRate = ratio(row.clicks, row.sends);
    row.ctor = ratio(row.clicks, row.opens);
    row.bounceRate = ratio(row.bounces, row.sends);
    row.unsubRate = ratio(row.unsubs, row.sends);
    row.complaintRate = ratio(row.complaints || 0, row.sends);
    var enough = row.sends >= RULES.minSendsForRates;
    row.bounceSev = enough ? severity(row.bounceRate, RULES.bounceWarn, RULES.bounceCrit) : null;
    row.unsubSev = enough ? severity(row.unsubRate, RULES.unsubWarn, RULES.unsubCrit) : null;
    row.complaintSev = enough && (row.complaints || 0) >= RULES.minComplaints ? severity(row.complaintRate, RULES.complaintWarn, RULES.complaintCrit) : null;
    row.flagged = !!(row.bounceSev || row.unsubSev || row.complaintSev);
    return row;
  }
  // "Hard 2.10% \u00b7 Soft 1.00% \u00b7 Block 0.30%" (empty when the data has no categories)
  function bounceMix(p) {
    if (p.hard == null && p.soft == null && p.block == null) return '';
    var other = Math.max(0, p.bounces - (p.hard || 0) - (p.soft || 0) - (p.block || 0));
    return [['Hard', p.hard], ['Soft', p.soft], ['Block', p.block], [t('other'), other]]
      .filter(function (x) { return x[1]; })
      .map(function (x) { return x[0] + ' ' + fmtPct(ratio(x[1], p.sends), 2); }).join(' \u00b7 ');
  }
  function bounceAdvice(p) {
    if (p.hard == null) return t('To see the contacts, check the _Bounce Data View.');
    var h = p.hard || 0, s = p.soft || 0, b = p.block || 0;
    if (b && b >= h && b >= s) return t('Mostly block bounces (the receiving server refused the mail). The reason is in the provider answer; to see the contacts, check the _Bounce Data View.');
    if (h && h >= s) return t('Mostly hard bounces (the provider answered that the address or the domain does not exist). To see the contacts, check the _Bounce Data View.');
    return t('Mostly soft bounces (temporary failures, such as a full mailbox). To see the contacts, check the _Bounce Data View.');
  }
  function severity(v, warn, crit) { return v == null ? null : v >= crit ? 'critical' : v >= warn ? 'warning' : null; }

  // now = when this BU's automation data was refreshed, so stale data does not look like missing runs
  function summarizeAutomation(a, now) {
    a.ref = now;
    a.runs.sort(function (x, y) { return cmp(y.sched, x.sched); });
    var dayKeys = Object.keys(a.days).sort(), i;

    // 30-day totals from the daily picture, and whether it only runs on weekdays
    a.runs30 = 0; a.complete30 = 0; a.errors30 = 0;
    var runDays = 0, weekendDays = 0, baseSum = 0, baseCnt = 0;
    dayKeys.forEach(function (k) {
      var d = a.days[k], day = parseDate(k + 'T12:00:00');
      a.runs30 += d.runs; a.complete30 += d.complete; a.errors30 += d.error;
      if (d.runs) { runDays++; var wd = day.getDay(); if (wd === 0 || wd === 6) weekendDays++; }
      // the rest of the month (before the last 7 days) is the baseline for "getting slower"
      if (d.avg != null && d.complete && now - day > RULES.longRunDays * DAY) { baseSum += d.avg * d.complete; baseCnt += d.complete; }
    });
    a.weekdaysOnly = runDays >= 8 && weekendDays === 0;
    a.baseAvg = baseCnt >= 5 ? baseSum / baseCnt : null;

    // Usual interval: from the detailed runs when there are enough of them, otherwise from the
    // last run of each day (covers automations that run every few days or weekly).
    var asc = a.runs.slice().reverse(), pairs = [];
    for (i = 1; i < asc.length; i++) if (asc[i].sched && asc[i - 1].sched) pairs.push([asc[i - 1].sched, asc[i].sched]);
    if (asc.length < 3) {
      pairs = [];
      for (i = 1; i < dayKeys.length; i++) {
        var p = a.days[dayKeys[i - 1]].lastSched, c = a.days[dayKeys[i]].lastSched;
        if (p && c) pairs.push([p, c]);
      }
    }
    a.interval = median(pairs.map(function (x) { return x[1] - x[0]; }));
    // Longest pause of the last 8 days: automations that run at fixed hours have a long gap every night
    var recent = pairs.filter(function (x) { return now - x[1] <= 8 * DAY; });
    a.maxGap = recent.length ? Math.max.apply(null, recent.map(function (x) { return busyMs(x[0], x[1], a.weekdaysOnly); })) : 0;

    var lastDay = dayKeys.length ? a.days[dayKeys[dayKeys.length - 1]] : null;
    a.last = a.runs[0] || (lastDay && lastDay.lastSched
      ? { sched: lastDay.lastSched, status: lastDay.lastStatus || 'Unknown', start: null, end: null, dur: null, step: '', error: '' } : null);
    a.lastSched = a.last && a.last.sched;
    a.plan = schedulePlan(a.interval, a.lastSched);

    // Run-level rules use the detailed runs
    var since = function (ms) { return a.runs.filter(function (r) { return r.sched && now - r.sched <= ms; }); };
    var in7 = since(7 * DAY), in24 = since(RULES.failureWindowHours * HOUR), inLong = since(RULES.longRunDays * DAY);
    a.fails7 = in7.filter(function (r) { return lc(r.status) === 'error'; });
    a.fails24 = in24.filter(function (r) { return lc(r.status) === 'error'; });
    a.skips7 = in7.filter(function (r) { return lc(r.status) === 'skipped'; });
    var durs = inLong.filter(function (r) { return lc(r.status) === 'complete' && r.dur != null; }).map(function (r) { return r.dur; });
    a.avgDur = durs.length ? durs.reduce(function (s, x) { return s + x; }, 0) / durs.length : null;
    a.maxDur = durs.length ? Math.max.apply(null, durs) : null;
    a.slower = a.avgDur != null && a.baseAvg != null && a.avgDur >= RULES.slowerFactor * a.baseAvg && a.avgDur >= RULES.slowerMinMinutes * 60;
    // Slowest step and slowest query/script step of the window
    a.slowRun = null; a.riskRun = null;
    inLong.forEach(function (r) {
      if (r.slowSec != null && (!a.slowRun || r.slowSec > a.slowRun.slowSec)) a.slowRun = r;
      if (r.qSec != null && r.qSec >= RULES.queryStepWarnMinutes * 60 && (!a.riskRun || r.qSec > a.riskRun.qSec)) a.riskRun = r;
    });
    a.running = a.runs.filter(function (r) { return lc(r.status) === 'running'; }).length;
    var streak = 0;
    for (var j = 0; j < a.runs.length; j++) {
      var s = lc(a.runs[j].status);
      if (s === 'skipped' || s === 'running') continue;
      if (s === 'error') streak++; else break;
    }
    a.failStreak = streak;
    return a;
  }

  function elapsedSince(a, now) { return busyMs(a.lastSched, now, a.weekdaysOnly); }
  // Time between two moments. Saturdays and Sundays do not count for weekday-only automations.
  function busyMs(from, to, weekdaysOnly) {
    var ms = to - from;
    if (!weekdaysOnly) return ms;
    var d = startOfDay(from);
    d.setDate(d.getDate() + 1);
    for (; d < to; d.setDate(d.getDate() + 1)) {
      var wd = d.getDay();
      if (wd === 0 || wd === 6) ms -= Math.min(DAY, to - d);
    }
    return Math.max(0, ms);
  }

  function schedulePlan(interval, last) {
    if (!interval || !last) return { kind: 'unknown' };
    var h = interval / HOUR;
    if (Math.abs(h - 24) < 1) return { kind: 'daily', t: fmtTime(last) };
    if (Math.abs(h - 168) < 2) return { kind: 'weekly', d: WEEKDAYS[last.getDay()], t: fmtTime(last) };
    if (h < 1) return { kind: 'minutes', n: Math.max(1, Math.round(interval / 60000)) };
    if (h < 24) return { kind: 'hours', n: Math.round(h) };
    return { kind: 'days', n: Math.round(h / 24) };
  }
  function scheduleLabel(p) {
    return p.kind === 'daily' ? t('Daily {t}', p) : p.kind === 'weekly' ? t('Weekly {d} {t}', p)
      : p.kind === 'minutes' ? t('Every {n} min', p) : p.kind === 'hours' ? t('Every {n}h', p) : p.kind === 'days' ? t('Every {n} days', p) : t('Unknown');
  }
  function scheduleInline(p) {
    return p.kind === 'daily' ? t('daily at {t}', p) : p.kind === 'weekly' ? t('weekly on {d} at {t}', p)
      : p.kind === 'minutes' ? t('every {n} min', p) : p.kind === 'hours' ? t('every {n}h', p) : p.kind === 'days' ? t('every {n} days', p) : t('Unknown');
  }

  // -------------------------------------------------------------------------
  // Alerts
  // -------------------------------------------------------------------------
  // sources[x].automation can be one name or a map per business unit: { RTL: '...', CRD: '...' }
  function automationFor(src, bu) {
    var a = src && src.automation;
    if (a && typeof a === 'object') return a[bu] || a['*'] || Object.keys(a).map(function (k) { return a[k]; }).join(' / ');
    return a || '';
  }

  // Alert groups. Every alert has a rule; the Alerts tab groups by it.
  var RULE_INFO = {
    'stale-data': { title: 'Dashboard data is stale' },
    'auto-fail24': { title: 'Failed in the last 24 hours' },
    'auto-fail7': { title: 'Repeated failures in 7 days' },
    'auto-skips': { title: 'Skipped runs' },
    'auto-slower': { title: 'Automations getting slower' },
    'auto-step': { title: 'Queries close to the time limit' },
    'auto-overdue': { title: 'Automations without recent runs' },
    'bounce': { title: 'Bounce rate above the threshold' },
    'domain-block': { title: 'Provider blocking at a domain' },
    'unsub': { title: 'Unsubscribe rate above the threshold' },
    'complaint': { title: 'Spam complaints above the threshold' },
    'stopped-sending': { title: 'Journeys that stopped sending email' },
    'draft-live': { title: 'Drafts on top of a running version' }
  };
  // Cleanup: not urgent, listed with a count and a link to the Journeys tab.
  var CLEANUP_INFO = {
    'idle': { label: 'No recent email', title: 'Running journeys with no recent email sent',
      desc: 'No email sent in 30 days, or a one-off campaign that sent its emails in a few days and none in the last {n}. Often a finished campaign left Running. Only email is counted: the journey may still send WhatsApp, SMS or push.',
      p: function () { return { n: RULES.silentRunningDays }; } },
    'never-published': { label: 'Never published', title: 'Journeys never published',
      desc: 'The only version is a draft untouched for {n}+ days.',
      p: function () { return { n: RULES.staleDraftDays }; } },
    'draft-on-top': { label: 'Forgotten drafts', title: 'Drafts forgotten on top of a published version',
      desc: 'A newer version was left as a draft for a long time on top of the version that was published. The list shows the published version and its status (Running, Stopped...); the draft shows under the name.' },
    'many-versions': { label: 'Many versions', title: 'Journeys with many versions',
      desc: 'Long version chains make reporting and troubleshooting harder. Consider recreating the journey at the next big change.' },
    'removed': { label: 'Removed from source', title: 'Versions no longer returned by _Journey',
      desc: 'Probably deleted in Journey Builder. They stay in the dashboard history.' },
    'dead-domains': { tab: 'inline', label: 'Almost every email bounces', title: 'Domains where {p} or more of the emails bounce',
      desc: '{p} or more of the journey emails sent to these domains in 30 days bounced.',
      p: function () { return { p: fmtPct(RULES.deadDomainRate, 0) }; } },
    'idle-autos': { tab: 'automations', label: 'Stopped automations', title: 'Automations with no runs for more than {n} days',
      desc: 'They may have been paused on purpose. They leave the list once the last run is older than 30 days.',
      p: function () { return { n: RULES.overdueAlertMaxDays }; } }
  };

  function computeAlerts(m) {
    var out = [], now = m.now, cleanup = {};
    function add(o) { out.push(o); }
    function days(d) { return d ? (now - d) / DAY : Infinity; }
    function clean(key, v) {
      var id = jk(v), c = cleanup[key] || (cleanup[key] = { key: key, items: {} });
      c.items[id] = { id: id, bu: v.bu, name: v.name };
      (m.flags[id] = m.flags[id] || {})[key] = true;
    }

    // Data freshness, per dataset and per business unit: is the dashboard itself up to date?
    ['inventory', 'performance', 'automations'].forEach(function (ds) {
      var src = CFG.sources[ds] || {};
      Object.keys(m.refreshedByBu[ds]).forEach(function (bu) {
        var at = m.refreshedByBu[ds][bu], auto = automationFor(src, bu);
        if (at && (now - at) / HOUR > RULES.dataStaleHours) {
          add({ rule: 'stale-data', sev: 'critical', cat: 'Data', title: t('Dashboard data is stale'), entity: (src.de || ds) + ' \u00b7 ' + bu, bu: bu,
            detail: t('Last refresh {when} ({ago}). Check the automation {name}.', { when: fmtDate(at), ago: ago(at, now), name: auto }),
            link: { tab: 'automations', q: auto } });
        }
      });
    });

    // Journeys: the newest version (drafts, default names)
    m.tops.forEach(function (v) {
      var age = days(v.modified);
      if (lc(v.status) === 'draft' && age >= RULES.staleDraftDays) {
        var live = v.live, liveOn = live && /^(running|published)$/.test(lc(live.status));
        if (liveOn && age < RULES.draftAlertMaxDays) {
          add({ rule: 'draft-live', sev: 'warning', cat: 'Journeys', title: t('Draft untouched for {n} days', { n: Math.floor(age) }), entity: v.name, bu: v.bu, journeyId: jk(v),
            detail: t('Version {v} is a draft while version {p} is {s}.', { v: v.version, p: live.version, s: lc(live.status) }),
            link: { tab: 'journeys', q: v.name } });
        } else {
          clean(live ? 'draft-on-top' : 'never-published', v);
        }
      }
    });

    // Journeys: the current version
    m.latest.forEach(function (v) {
      var s = lc(v.status);
      if (RULES.versionSprawl && v.versionCount >= RULES.versionSprawl) clean('many-versions', v);
      if ((s === 'running' || s === 'published') && v.activities.some(function (a) { return a.ActivityType === 'EMAILV2'; })) {
        var pj = m.perfByJourney[jk(v)] || null, last = pj && pj.last;
        var quiet = last ? ((m.refreshedByBu.performance[v.bu] || now) - last) / DAY : Infinity;
        if (!last) clean('idle', v);
        else if (quiet > RULES.silentRunningDays && pj.span < RULES.continuousDays * DAY) clean('idle', v);
        else if (quiet > RULES.silentRunningDays) {
          add({ rule: 'stopped-sending', sev: 'warning', cat: 'Journeys', title: t('Running, but no email sent for {n} days', { n: Math.floor(quiet) }),
            entity: v.name, bu: v.bu, journeyId: jk(v),
            detail: t('Last email sent {when}. ', { when: fmtDate(last) }) + t('It may be worth checking the entry source and its schedule.') + ' ' + t('Only email is counted: WhatsApp, SMS and push sends do not count here.'),
            link: { tab: 'journeys', q: v.name } });
        }
      }
    });

    // Versions the source stopped returning (deleted in Journey Builder): kept for history
    m.versions.forEach(function (v) {
      var buAt = m.refreshedByBu.inventory[v.bu];
      if (buAt && v.lastSeen && (buAt - v.lastSeen) / HOUR > RULES.removedFromSourceHours) clean('removed', v);
    });

    // Email performance (only with enough volume to be meaningful): one alert per journey and metric
    var flagged = {}, flaggedKeys = [];
    m.perfRows.forEach(function (p) {
      [['bounce', p.bounceSev], ['unsub', p.unsubSev], ['complaint', p.complaintSev]].forEach(function (x) {
        if (!x[1]) return;
        var key = x[0] + '|' + (p.journeyId || p.obj);
        if (!flagged[key]) { flagged[key] = { rule: x[0], rows: [] }; flaggedKeys.push(key); }
        flagged[key].rows.push(p);
      });
    });
    var MET = {
      bounce: { rate: 'bounceRate', sev: 'bounceSev', n: 'bounces', w: fmtPct(RULES.bounceWarn, 0), c: fmtPct(RULES.bounceCrit, 0),
        one: 'Bounce rate {r}', many: 'Bounce rate up to {r} in {n} emails',
        d1: '{x} bounces from {s} sends in 30 days (warning {w}, critical {c}).',
        dn: '{x} bounces from {s} sends in these emails, last 30 days (warning {w}, critical {c}): {list}.' },
      unsub: { rate: 'unsubRate', sev: 'unsubSev', n: 'unsubs', w: fmtPct(RULES.unsubWarn, 1), c: fmtPct(RULES.unsubCrit, 1),
        one: 'Unsubscribe rate {r}', many: 'Unsubscribe rate up to {r} in {n} emails',
        d1: '{x} unsubscribes from {s} sends in 30 days (warning {w}, critical {c}).',
        dn: '{x} unsubscribes from {s} sends in these emails, last 30 days (warning {w}, critical {c}): {list}.' },
      complaint: { rate: 'complaintRate', sev: 'complaintSev', n: 'complaints', w: fmtPct(RULES.complaintWarn, 1), c: fmtPct(RULES.complaintCrit, 1),
        one: 'Spam complaint rate {r}', many: 'Spam complaint rate up to {r} in {n} emails',
        d1: '{x} spam complaints from {s} sends in 30 days (warning {w}, critical {c}).',
        dn: '{x} spam complaints from {s} sends in these emails, last 30 days (warning {w}, critical {c}): {list}.' }
    };
    flaggedKeys.forEach(function (key) {
      var g = flagged[key], k = g.rule, M = MET[k], rows = g.rows;
      rows.sort(function (a, b) { return b[M.rate] - a[M.rate]; });
      var p = rows[0], tot = { sends: 0, bounces: 0, hard: null, soft: null, block: null };
      var events = 0;
      rows.forEach(function (r) {
        tot.sends += r.sends; tot.bounces += r.bounces; events += r[M.n];
        ['hard', 'soft', 'block'].forEach(function (c) { if (r[c] != null) tot[c] = (tot[c] || 0) + r[c]; });
      });
      var o = { rule: k, cat: 'Performance', bu: p.bu, journeyId: p.journeyId,
        sev: rows.some(function (r) { return r[M.sev] === 'critical'; }) ? 'critical' : 'warning' };
      var par = { x: fmtNum(events), s: fmtNum(tot.sends), w: M.w, c: M.c };
      if (rows.length === 1) {
        o.entity = p.activity + ' \u00b7 ' + p.journey + (p.version ? ' v' + p.version : '');
        o.title = t(M.one, { r: fmtPct(p[M.rate], k === 'complaint' ? 3 : 2) });
        o.detail = t(M.d1, par);
        o.link = { tab: 'performance', q: p.activity };
      } else {
        var seen = {};
        rows.forEach(function (r) { seen[r.activity] = (seen[r.activity] || 0) + 1; });
        par.list = rows.slice(0, 4).map(function (r) { return r.activity + (seen[r.activity] > 1 && r.version ? ' v' + r.version : '') + ' (' + fmtPct(r[M.rate], 2) + ')'; }).join(', ') +
          (rows.length > 4 ? t(' and {n} more', { n: rows.length - 4 }) : '');
        o.entity = p.journey;
        o.title = t(M.many, { r: fmtPct(p[M.rate], 2), n: rows.length });
        o.detail = t(M.dn, par);
        o.link = { tab: 'performance', q: p.journey };
      }
      if (k === 'bounce') {
        var mix = bounceMix(tot);
        o.detail += (mix ? ' ' + mix + '.' : '') + mainReasonText(rows, tot.bounces) + ' ' + bounceAdvice(tot);
      }
      add(o);
    });

    // Bounce by recipient domain: an alert only when the provider is blocking; domains where almost everything bounces go to Cleanup
    m.domains.forEach(function (d) {
      if (d.dead) {
        var cd = cleanup['dead-domains'] || (cleanup['dead-domains'] = { key: 'dead-domains', items: {} });
        cd.items[d.key] = { id: d.key, bu: d.bu, name: d.domain, rate: d.bounceRate, sends: d.sends };
      }
      if (!d.blockAlert) return;
      var br = d.reasons.filter(function (r) { return /^block/i.test(r.cat); })[0];
      add({ rule: 'domain-block', cat: 'Performance', sev: d.blockAlert, bu: d.bu, entity: d.domain,
        title: t('{r} of the emails blocked by {d}', { r: fmtPct(d.blockRate, 2), d: d.domain }),
        detail: t('{x} block bounces from {s} journey email sends to this domain in 30 days (warning {w}, critical {c}): the receiving server refused the mail.',
          { x: fmtNum(d.block), s: fmtNum(d.sends), w: fmtPct(RULES.bounceWarn, 0), c: fmtPct(RULES.bounceCrit, 0) }) +
          (br && br.reason ? ' ' + t('Provider answer: "{a}".', { a: br.reason.slice(0, 200) }) : '') +
          senderList(d.emails) + ' ' +
          t('To see the contacts, check the _Bounce Data View.'),
        link: { tab: 'performance', by: 'bounce' } });
    });

    // Automations
    m.automations.forEach(function (a) {
      var link = { tab: 'automations', q: a.name, open: a.bu + '|' + a.name };
      if (a.fails24.length) {
        var f = a.fails24[0];
        add({ rule: 'auto-fail24', sev: 'critical', cat: 'Automations',
          title: t('Failed in the last 24 hours') + (a.failStreak > 1 ? t(' \u00b7 {n} runs in a row', { n: a.failStreak }) : ''),
          entity: a.name, bu: a.bu,
          detail: (f.step ? f.step + ': ' : '') + (f.error || t('No error details.')) + ' (' + fmtDate(f.sched) + ')',
          link: link });
      } else if (a.fails7.length >= RULES.repeatedFailures) {
        var lf = a.fails7[0];
        add({ rule: 'auto-fail7', sev: 'warning', cat: 'Automations', title: t('Failed {n} times in 7 days', { n: a.fails7.length }), entity: a.name, bu: a.bu,
          detail: t('Last failure {when} \u00b7 ', { when: fmtDate(lf.sched) }) + (lf.step ? lf.step + ': ' : '') + (lf.error || t('No error details.')),
          link: link });
      }
      if (a.skips7.length >= RULES.skippedRuns) {
        add({ rule: 'auto-skips', sev: 'warning', cat: 'Automations', title: t('{n} skipped runs in 7 days', { n: a.skips7.length }), entity: a.name, bu: a.bu,
          detail: t('A scheduled run is skipped when the previous one is still running. Schedule: {s}.', { s: scheduleInline(a.plan) }),
          link: link });
      }
      if (a.slower) {
        add({ rule: 'auto-slower', sev: 'warning', cat: 'Automations', title: t('{p}% slower than usual', { p: Math.round((a.avgDur / a.baseAvg - 1) * 100) }), entity: a.name, bu: a.bu,
          detail: t('Average {a} in the last {n} days, against {b} in the rest of the month. Longest run {m}.',
            { a: fmtDuration(a.avgDur), n: RULES.longRunDays, b: fmtDuration(a.baseAvg), m: fmtDuration(a.maxDur) }) +
            (a.slowRun ? ' ' + t('Slowest step: {s} ({d}).', { s: a.slowRun.slowStep, d: fmtDuration(a.slowRun.slowSec) }) : ''),
          link: link });
      }
      if (a.riskRun) {
        add({ rule: 'auto-step', sev: 'warning', cat: 'Automations', title: t('{s} took {d}', { s: a.riskRun.qStep, d: fmtDuration(a.riskRun.qSec) }), entity: a.name, bu: a.bu,
          detail: t('Run of {when}. Query and script activities fail at 30 minutes.', { when: fmtDate(a.riskRun.sched) }),
          link: link });
      }
      a.idle = false;
      if (a.interval && a.lastSched && elapsedSince(a, a.ref || now) > Math.max(RULES.overdueFactor * a.interval, a.maxGap || 0) + HOUR) {
        if ((a.ref || now) - a.lastSched > RULES.overdueAlertMaxDays * DAY) {
          a.idle = true;
          var ci = cleanup['idle-autos'] || (cleanup['idle-autos'] = { key: 'idle-autos', items: {} });
          ci.items[a.bu + '|' + a.name] = { id: a.bu + '|' + a.name, bu: a.bu, name: a.name };
        } else add({ rule: 'auto-overdue', sev: 'warning', cat: 'Automations', title: t('No runs since {when}', { when: fmtDate(a.lastSched) }), entity: a.name, bu: a.bu,
          detail: t('It usually runs {s}. It may be paused, or its schedule was changed.', { s: scheduleInline(a.plan) + (a.weekdaysOnly ? t(' on weekdays') : '') }),
          link: link });
      }
    });

    out.forEach(function (a, i) {
      a.id = 'al' + i;
      if (a.journeyId) m.alertsByJourney[a.journeyId] = (m.alertsByJourney[a.journeyId] || 0) + 1;
    });
    m.alerts = out.sort(function (x, y) { return SEV_ORDER[x.sev] - SEV_ORDER[y.sev] || cmp(x.entity, y.entity); });
    m.cleanup = Object.keys(CLEANUP_INFO).filter(function (k) { return cleanup[k]; }).map(function (k) {
      var items = Object.keys(cleanup[k].items).map(function (id) { return cleanup[k].items[id]; });
      var info = CLEANUP_INFO[k];
      return { key: k, items: items, label: info.label, title: info.title, desc: info.desc, tab: info.tab || 'journeys', p: info.p ? info.p() : {} };
    });
  }

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------
  var TABS = ['journeys', 'performance', 'automations', 'alerts'];
  var TAB_LABEL = { journeys: 'Journeys', performance: 'Performance', automations: 'Automations', alerts: 'Alerts' };
  var CAT_LABEL = { Data: 'Data', Journeys: 'Journeys', Performance: 'Performance', Automations: 'Automations' };
  function freshState() {
    return {
      tab: 'journeys',
      bu: 'ALL',
      j: { q: '', act: '', status: '', channel: '', flag: '', group: 'all', sort: { k: 'modified', d: -1 }, page: 1, size: 50, open: {}, vopen: {} },
      p: { q: '', flag: '', status: '', sender: '', period: '30', by: 'journey', sort: { k: 'sends', d: -1 }, page: 1, size: 50, open: {} },
      a: { q: '', filter: 'all', view: 'grid', sort: { k: 'risk', d: 1 }, open: {} },
      al: { q: '', sev: 'all', cat: 'all', open: {} }
    };
  }
  var S = freshState();
  var root;

  function buOk(bu) { return S.bu === 'ALL' || bu === S.bu || bu === 'ALL'; }

  // -------------------------------------------------------------------------
  // Small render helpers
  // -------------------------------------------------------------------------
  function statusBadge(s) { return '<span class="badge ' + (STATUS_TONE[lc(s)] || 'neutral') + '">' + esc(s) + '</span>'; }
  function runBadge(s) { return '<span class="badge ' + (RUN_TONE[lc(s)] || 'neutral') + '">' + esc(s) + '</span>'; }
  function buTag(bu) { return '<span class="tag" title="' + esc(buLabel(bu)) + '">' + esc(bu === 'ALL' ? '*' : bu) + '</span>'; }
  function channelChip(type) {
    var c = CHANNELS[type];
    return '<span class="chip' + (c ? '' : ' n') + '" title="' + esc(c ? c.label : type) + '">' + esc(c ? c.code : type) + '</span>';
  }
  function sevIcon(sev) { return sev === 'critical' ? I.critical : sev === 'warning' ? I.warning : I.info; }
  function sevLabel(sev) { return t(sev === 'critical' ? 'Critical' : sev === 'warning' ? 'Warning' : 'Info'); }
  function rateCell(rate, sev, digits) {
    var txt = fmtPct(rate, digits);
    if (!sev) return txt;
    return '<span class="flag ' + sev + '" title="' + esc(t('{sev} threshold', { sev: sevLabel(sev) })) + '">' + sevIcon(sev) + txt + '</span>';
  }
  function kpi(label, value, hint, sev) {
    return '<div class="card"><div class="label">' + (sev ? '<span class="flag ' + sev + '">' + sevIcon(sev) + '</span>' : '') + esc(label) + '</div>' +
      '<div class="value">' + value + '</div>' + (hint ? '<div class="hint">' + hint + '</div>' : '') + '</div>';
  }
  function th(tab, key, label, cls) {
    var st = S[tab].sort, on = st.k === key;
    return '<th class="sortable ' + (cls || '') + '" data-act="sort" data-tab="' + tab + '" data-key="' + key + '" aria-sort="' +
      (on ? (st.d > 0 ? 'ascending' : 'descending') : 'none') + '">' + esc(t(label)) + ' <span class="arrow">' + (on ? (st.d > 0 ? '\u25b2' : '\u25bc') : '') + '</span></th>';
  }
  function copyBtn(value, label) {
    var txt = esc(t('Copy {label}', { label: t(label) }));
    return '<button class="icon-btn" data-act="copy" data-value="' + esc(value) + '" title="' + txt + '" aria-label="' + txt + '">' + I.copy + '</button>';
  }
  function searchBox(model, value, placeholder) {
    var ph = esc(t(placeholder));
    return '<label class="search">' + I.search + '<span class="sr-only">' + ph + '</span>' +
      '<input class="input" type="search" data-model="' + model + '" value="' + esc(value) + '" placeholder="' + ph + '"></label>';
  }
  function select(model, value, options, label) {
    return '<label><span class="sr-only">' + esc(t(label)) + '</span><select class="select" data-model="' + model + '">' +
      options.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') +
      '</select></label>';
  }
  function pager(tab, total) {
    var st = S[tab], pages = Math.max(1, Math.ceil(total / st.size));
    if (st.page > pages) st.page = pages;
    var from = total ? (st.page - 1) * st.size + 1 : 0, to = Math.min(total, st.page * st.size);
    return '<div class="pager"><div>' + t('Showing {a}\u2013{b} of {n}', { a: '<strong>' + fmtNum(from), b: fmtNum(to) + '</strong>', n: '<strong>' + fmtNum(total) + '</strong>' }) + '</div>' +
      '<div class="controls">' + select(tab + '.size', st.size, [50, 100, 250].map(function (n) { return [n, t('{n} per page', { n: n })]; }), 'Rows per page') +
      '<button class="btn btn-sm" data-act="page" data-tab="' + tab + '" data-dir="-1"' + (st.page <= 1 ? ' disabled' : '') + '>' + t('Previous') + '</button>' +
      '<span>' + t('Page {p} of {n}', { p: st.page, n: pages }) + '</span>' +
      '<button class="btn btn-sm" data-act="page" data-tab="' + tab + '" data-dir="1"' + (st.page >= pages ? ' disabled' : '') + '>' + t('Next') + '</button></div></div>';
  }
  function pageSlice(tab, list) { var st = S[tab]; return list.slice((st.page - 1) * st.size, st.page * st.size); }
  function initials(name) { return String(name || '?').split(/[\s._-]+/).filter(Boolean).slice(0, 2).map(function (s) { return s[0].toUpperCase(); }).join(''); }
  function userName() { return CFG.mode === 'demo' ? DEMO_USER.name : (CFG.user || ''); }
  function note(text) { return '<p class="muted" style="font-size:12.5px">' + text + '</p>'; }
  // Small rounded label; with act it is a button (for example: open the alerts of a journey).
  function pill(text, tone, act, q) {
    if (act) return '<button class="pill ' + tone + '" data-act="' + act + '" data-q="' + esc(q || '') + '">' + text + '</button>';
    return '<span class="pill ' + tone + '">' + text + '</span>';
  }
  // Info icon with a tooltip, for technical details that most readers do not need.
  function freshnessInfo() {
    var oldest = null, lines = [];
    ['inventory', 'performance', 'automations'].forEach(function (ds) {
      var by = D.refreshedByBu[ds];
      Object.keys(by).sort().forEach(function (bu) {
        if (!by[bu]) return;
        if (!oldest || by[bu] < oldest) oldest = by[bu];
        lines.push(t(ds) + ' \u00b7 ' + bu + ': ' + fmtDate(by[bu]));
      });
    });
    return { oldest: oldest, lines: lines, stale: !!oldest && (D.now - oldest) / HOUR > RULES.dataStaleHours };
  }

  // -------------------------------------------------------------------------
  // Login (demo mode only - in Marketing Cloud the CloudPage renders it server-side)
  // -------------------------------------------------------------------------
  function renderLogin(error, typedUser) {
    root.innerHTML =
      '<div class="login-wrap"><form class="login-card" id="login-form" autocomplete="off" novalidate>' +
      '<div class="brand">' + I.mark + '<div class="brand-name"><strong>' + esc(CFG.brand) + '</strong><span>Marketing Operations</span></div></div>' +
      '<h1>' + esc(CFG.title) + '</h1><p class="sub">' + t('Restricted access. Sign in with your team account.') + '</p>' +
      (error ? '<div class="login-error" role="alert">' + esc(error) + '</div>' : '') +
      '<div class="field"><label for="u">' + t('Username') + '</label><input id="u" name="u" autocomplete="username" value="' + esc(typedUser != null ? typedUser : DEMO_USER.username) + '" required></div>' +
      '<div class="field"><label for="p">' + t('Password') + '</label><input id="p" name="p" type="password" autocomplete="current-password" value="' + esc(typedUser != null ? '' : DEMO_USER.password) + '" required></div>' +
      '<button class="btn btn-primary btn-block" type="submit">' + t('Sign in') + '</button>' +
      '<div class="login-note"><strong>Demo:</strong> the credentials are prefilled, just click <em>Sign in</em>. ' +
      'This copy runs on GitHub Pages with fictional data. In Marketing Cloud the same form posts to AMPscript, which checks a salted SHA-256 hash, locks the account after 5 failed attempts and issues an HttpOnly session cookie.</div>' +
      '<div class="login-foot">' + esc(CFG.brand) + ' is a fictional brand.</div>' +
      '</form></div>';
    var form = document.getElementById('login-form');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var u = form.u.value.trim(), p = form.p.value;
      if (u.toLowerCase() === DEMO_USER.username && p === DEMO_USER.password) {
        store.set(SESSION_KEY, JSON.stringify({ u: DEMO_USER.username, at: Date.now() }));
        start();
      } else {
        renderLogin(t('Invalid username or password.'), u);
      }
    });
    (form.p.value ? form.querySelector('button[type=submit]') : form.p).focus();
  }

  function logout() {
    if (CFG.mode === 'sfmc') {
      var f = document.createElement('form');
      f.method = 'POST';
      f.action = CFG.logoutUrl || window.location.pathname;
      var i = document.createElement('input');
      i.type = 'hidden'; i.name = 'action'; i.value = 'logout';
      f.appendChild(i);
      document.body.appendChild(f);
      f.submit();
      return;
    }
    store.del(SESSION_KEY);
    S = freshState();
    D = null;
    renderLogin();
  }

  // -------------------------------------------------------------------------
  // Shell
  // -------------------------------------------------------------------------
  function renderShell() {
    var fr = freshnessInfo();
    var user = userName();
    root.innerHTML =
      '<header class="topbar">' +
      '<div class="brand">' + I.mark + '<div class="brand-name"><strong>' + esc(CFG.title) + '</strong><span>' + esc(CFG.brand) + ' \u00b7 Marketing Cloud</span></div></div>' +
      (CFG.mode === 'demo' ? '<span class="env-badge" title="Fictional data served from GitHub Pages">' + t('Demo data') + '</span>' : '') +
      '<div class="spacer"></div>' +
      '<div class="freshness' + (fr.stale ? ' stale' : '') + '" title="' + esc(t('Last refresh of each dataset') + ':\n' + fr.lines.join('\n')) + '">' +
      (fr.stale ? I.warning : '') + esc(fr.oldest ? t('Data refreshed {when} {tz}', { when: fmtDate(fr.oldest), tz: CFG.tz }) : t('No refresh date')) + '</div>' +
      (user ? '<div class="user-chip"><span class="avatar" aria-hidden="true">' + esc(initials(user)) + '</span><span class="uname">' + esc(user) + '</span></div>' : '') +
      '<button class="btn btn-ghost btn-sm" data-act="logout" title="' + t('Sign out') + '">' + I.logout + '<span>' + t('Sign out') + '</span></button>' +
      '</header>' +
      '<nav class="subbar" aria-label="Sections"><div class="tabs" role="tablist" id="tabs"></div><div class="spacer"></div>' +
      '<div class="bu-filter"><span id="bu-label">' + t('Business unit') + '</span><div class="segmented" role="group" aria-labelledby="bu-label" id="bu-seg"></div></div></nav>' +
      '<main id="view" tabindex="-1"></main>' +
      '<footer class="app-foot">' + esc(CFG.title) + ' v3.1.1' + (CFG.mode === 'demo' ? ' \u00b7 fictional data for ' + esc(CFG.brand) + ', a made-up brand' : '') + '</footer>' +
      '<div class="tooltip" id="tip" role="tooltip"></div>';
    renderNav();
    renderTab();
  }

  function renderNav() {
    var alerts = D.alerts.filter(function (a) { return buOk(a.bu) && a.sev !== 'info'; }).length;
    document.getElementById('tabs').innerHTML = TABS.map(function (id) {
      return '<button class="tab" role="tab" data-act="tab" data-tab="' + id + '" aria-selected="' + (S.tab === id) + '">' + t(TAB_LABEL[id]) +
        (id === 'alerts' && alerts ? '<span class="count" aria-label="' + esc(t('{n} open alerts', { n: alerts })) + '">' + alerts + '</span>' : '') + '</button>';
    }).join('');
    document.getElementById('bu-seg').innerHTML = ['ALL'].concat(D.bus).map(function (b) {
      return '<button data-act="bu" data-bu="' + esc(b) + '" aria-pressed="' + (S.bu === b) + '" title="' + esc(b === 'ALL' ? t('All business units') : buLabel(b)) + '">' + esc(b === 'ALL' ? t('All') : b) + '</button>';
    }).join('');
  }

  // Each tab renders a static part (title, toolbar) once, and a results part
  // ({ cards, body }) that re-renders on every filter change, so inputs keep focus.
  function renderTab() {
    var view = document.getElementById('view');
    var truncated = D.truncated.length
      ? '<div class="banner warn" role="status">' + I.warning + '<div>' + t('The API returned only the first rows of: {list}. Raise the page limit in the API or archive old rows.',
        { list: '<strong>' + esc(D.truncated.map(function (x) { return t(x); }).join(', ')) + '</strong>' }) + '</div></div>'
      : '';
    var html = { journeys: journeysTab, performance: performanceTab, automations: automationsTab, alerts: alertsTab }[S.tab]();
    view.innerHTML = truncated + html;
    renderResults();
  }

  function renderResults() {
    var el = document.getElementById('results');
    if (!el) return;
    var out = { journeys: journeysResults, performance: performanceResults, automations: automationsResults, alerts: alertsResults }[S.tab]();
    el.innerHTML = out.body;
    var cards = document.getElementById('cards');
    if (cards) cards.innerHTML = out.cards;
  }

  // -------------------------------------------------------------------------
  // Journeys
  // -------------------------------------------------------------------------
  function journeysTab() {
    return '<div class="page-head"><div><h2>' + t('Journey inventory') + '</h2><p>' +
      t('Every journey in its current version, with the version history one click away.') + '</p></div>' +
      '<button class="btn btn-sm" data-act="csv-j">' + I.download + t('Export CSV') + '</button></div>' +
      '<div id="cards"></div><section class="panel">' + journeysToolbar() + '<div id="results"></div></section>';
  }

  function journeysToolbar() {
    var f = S.j, statuses = {}, channels = {};
    D.latest.forEach(function (v) { statuses[v.status] = 1; v.activities.forEach(function (a) { channels[a.ActivityType] = 1; }); });
    var withAlerts = D.latest.filter(function (v) { return buOk(v.bu) && D.alertsByJourney[jk(v)]; }).length;
    var flags = [['', t('All journeys')], ['alerts', t('With an open alert') + ' (' + fmtNum(withAlerts) + ')']];
    return '<div class="toolbar">' +
      searchBox('j.q', f.q, 'Journey name') +
      searchBox('j.act', f.act, 'Activity or key') +
      select('j.status', f.status, [['', t('All statuses')]].concat(Object.keys(statuses).sort().map(function (s) { return [s, s]; })), 'Status') +
      select('j.channel', f.channel, [['', t('All channels')]].concat(Object.keys(channels).sort().map(function (c) { return [c, CHANNELS[c] ? CHANNELS[c].label : c]; })), 'Channel') +
      select('j.flag', f.flag === 'alerts' ? 'alerts' : '', flags, 'Alerts') +
      '<div class="right"><button class="btn btn-sm" data-act="reset" data-tab="j">' + t('Clear') + '</button></div></div>';
  }

  function journeyMatches() {
    var f = S.j;
    var q = lc(f.q.trim()), act = lc(f.act.trim());
    var out = [];
    function match(a) {
      return (!act || lc(a.ActivityName).indexOf(act) >= 0 || lc(a.ActivityExternalKey).indexOf(act) >= 0 ||
        lc(a.JourneyActivityObjectID).indexOf(act) >= 0 || lc(a.ActivityID).indexOf(act) >= 0) &&
        (!f.channel || a.ActivityType === f.channel);
    }
    D.latest.forEach(function (v) {
      if (!buOk(v.bu)) return;
      if (q && lc(v.name).indexOf(q) < 0) return;
      if (f.status && v.status !== f.status) return;
      if (f.flag) {
        if (f.flag === 'alerts' ? !D.alertsByJourney[jk(v)] : !(D.flags[jk(v)] || {})[f.flag]) return;
      }
      var hits = null, hitVersion = null;
      if (act || f.channel) {
        hits = v.activities.filter(match);
        if (!hits.length) {
          if (!act) return;
          // Not in the current version: look in the other versions already loaded (draft on top, versions still sending)
          var other = (D.byJourney[jk(v)] || []).filter(function (o) { return o !== v && o.activities.some(match); });
          if (!other.length) return;
          hitVersion = other[other.length - 1].version;
        }
      }
      out.push({ v: v, hits: hits, hitVersion: hitVersion });
    });
    return out;
  }
  function statusGroup(s) {
    s = lc(s);
    if (s === 'running' || s === 'published' || s === 'finishing') return 'active';
    if (s === 'stopped' || s === 'paused') return 'stopped';
    if (s === 'deleted') return 'deleted';
    return 'other';
  }
  var J_SORT = {
    name: function (x) { return x.v.name; }, version: function (x) { return x.v.version; }, status: function (x) { return x.v.status; },
    acts: function (x) { return x.v.activities.length; }, created: function (x) { return x.v.journeyCreated || x.v.created; },
    published: function (x) { return x.v.published; }, modified: function (x) { return x.v.modified; }, bu: function (x) { return x.v.bu; }
  };
  function journeyRows() {
    var f = S.j, all = journeyMatches();
    var rows = f.group === 'all' ? all : all.filter(function (x) { return statusGroup(x.v.status) === f.group; });
    return { all: all, rows: sortBy(rows, J_SORT[f.sort.k] || J_SORT.modified, f.sort.d) };
  }

  // A cleanup list opened from the Alerts tab: shown as a removable chip, not in the filter
  function cleanupChip() {
    var k = S.j.flag, c = k && k !== 'alerts' ? D.cleanup.filter(function (x) { return x.key === k; })[0] : null;
    if (!c) return '';
    var n = c.items.filter(function (x) { return buOk(x.bu); }).length;
    return '<div class="chip-row"><button class="filter-chip" data-act="jflag-clear" title="' + esc(t('Remove this filter')) + '">' +
      esc(t('Showing: {x}', { x: t(c.label) })) + ' (' + fmtNum(n) + ') <span aria-hidden="true">\u00d7</span></button>' +
      '<span class="muted">' + esc(t(CLEANUP_INFO[k] ? CLEANUP_INFO[k].desc : c.label, CLEANUP_INFO[k] && CLEANUP_INFO[k].p ? CLEANUP_INFO[k].p() : {})) + '</span></div>';
  }

  function journeysResults() {
    var f = S.j, res = journeyRows(), all = res.all, rows = res.rows;
    var counts = { all: all.length, active: 0, stopped: 0, deleted: 0, other: 0 };
    all.forEach(function (x) { counts[statusGroup(x.v.status)]++; });
    var cards = [
      ['all', 'Total journeys', counts.all, null],
      ['active', 'Active', counts.active, 'Running, published or finishing'],
      ['stopped', 'Stopped', counts.stopped, 'Stopped or paused'],
      ['deleted', 'Deleted', counts.deleted, null],
      ['other', 'Draft / other', counts.other, null]
    ];

    var body = pageSlice('j', rows).map(function (x) {
      var v = x.v, open = !!f.open[v.id];
      var chans = {};
      v.activities.forEach(function (a) { chans[a.ActivityType] = 1; });
      var nAlerts = D.alertsByJourney[jk(v)];
      var sub = buTag(v.bu) + ' ' + plural(v.versionCount, '{n} version', '{n} versions') +
        (v.pendingDraft ? ' \u00b7 ' + t('draft v{n} in progress', { n: v.pendingDraft.version }) : '') +
        (x.hits && x.hits.length ? ' \u00b7 ' + plural(x.hits.length, '{n} matching activity', '{n} matching activities') : '') +
        (x.hitVersion ? ' \u00b7 ' + t('activity found in v{n}', { n: x.hitVersion }) : '');
      var tr = '<tr class="row expandable' + (open ? ' open' : '') + '" data-act="toggle-j" data-id="' + esc(v.id) + '" tabindex="0" aria-expanded="' + open + '">' +
        '<td class="name"><span class="caret">' + I.chevron + '</span>' + brk(v.name) +
        (nAlerts ? ' ' + pill(I.warning + plural(nAlerts, '{n} alert', '{n} alerts'), 'warn', 'goto-alerts', v.name) : '') +
        '<span class="sub">' + sub + '</span></td>' +
        '<td class="num">v' + v.version + '</td>' +
        '<td>' + statusBadge(v.status) + '</td>' +
        '<td class="num">' + v.activities.length + '</td>' +
        '<td><div class="chips">' + Object.keys(chans).sort().map(channelChip).join('') + '</div></td>' +
        '<td class="nowrap hide-md">' + (fmtDay(v.journeyCreated) || '\u2014') + '</td>' +
        '<td class="nowrap">' + (fmtDay(v.published) || '<span class="muted">\u2014</span>') + '</td>' +
        '<td class="nowrap">' + (fmtDate(v.modified) || '\u2014') + '</td></tr>';
      if (open) tr += journeyDetail(v, x.hits);
      return tr;
    }).join('');

    return {
      cards: '<div class="cards">' + cards.map(function (c) {
        return '<button class="card" data-act="jgroup" data-group="' + c[0] + '" aria-pressed="' + (f.group === c[0]) + '"' + (c[3] ? ' title="' + esc(t(c[3])) + '"' : '') + '>' +
          '<div class="label">' + esc(t(c[1])) + '</div><div class="value">' + fmtNum(c[2]) + '</div></button>';
      }).join('') + '</div>',
      body: cleanupChip() + (rows.length
        ? '<div class="table-wrap"><table class="grid"><thead><tr>' +
          th('j', 'name', 'Journey') + th('j', 'version', 'Ver.', 'num') + th('j', 'status', 'Status') + th('j', 'acts', 'Activities', 'num') +
          '<th>' + t('Channels') + '</th>' + th('j', 'created', 'Created', 'hide-md') + th('j', 'published', 'Published') + th('j', 'modified', 'Modified') +
          '</tr></thead><tbody>' + body + '</tbody></table></div>' + pager('j', rows.length)
        : '<div class="empty">' + t('No journeys match these filters.') + '</div>')
    };
  }

  function activitiesTable(v, hits) {
    var hitIds = {};
    (hits || []).forEach(function (a) { hitIds[a.ActivityID] = 1; });
    var rows = v.activities.map(function (a) {
      var p = D.perfByObj[a.JourneyActivityObjectID];
      var isEmail = a.ActivityType === 'EMAILV2';
      var obj = String(a.JourneyActivityObjectID || '');
      return '<tr' + (hits && hitIds[a.ActivityID] ? ' class="hit"' : '') + '>' +
        '<td class="name"><strong>' + brk(a.ActivityName) + '</strong>' +
          (p && p.subject ? '<span class="sub" title="' + esc(t('Subject')) + '">' + esc(p.subject) + '</span>' : '') + '</td>' +
        '<td class="nowrap">' + channelChip(a.ActivityType) + ' <span class="muted">' + esc(CHANNELS[a.ActivityType] ? CHANNELS[a.ActivityType].label : a.ActivityType) + '</span></td>' +
        '<td><span class="copy-key mono">' + brk(a.ActivityExternalKey) + (a.ActivityExternalKey ? copyBtn(a.ActivityExternalKey, 'activity key') : '') + '</span></td>' +
        '<td>' + (obj ? '<span class="copy-key mono" title="' + esc(obj) + '">' + esc(obj.slice(0, 8)) + '\u2026' + copyBtn(obj, 'object ID') + '</span>' : '<span class="muted">\u2014</span>') + '</td>' +
        '<td class="num">' + (p ? fmtNum(p.sends) : isEmail ? '0' : '<span class="muted">n/a</span>') + '</td>' +
        '<td class="num">' + (p ? fmtPct(p.openRate) : '<span class="muted">\u2014</span>') + '</td>' +
        '<td class="num">' + (p ? fmtPct(p.clickRate) : '<span class="muted">\u2014</span>') + '</td>' +
        '<td class="num">' + (p ? rateCell(p.unsubRate, p.unsubSev, 2) : '<span class="muted">\u2014</span>') + '</td></tr>';
    }).join('');
    return '<table class="sub"><thead><tr><th>' + t('Activity') + '</th><th>' + t('Channel') + '</th><th>' + t('Activity key') + '</th><th>' + t('Object ID') + '</th>' +
      '<th class="num">' + t('Email sends 30d') + '</th><th class="num">' + t('Open rate') + '</th><th class="num">' + t('Click rate') + '</th><th class="num">' + t('Unsub rate') + '</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function versionsTable(cur, list) {
    var rows = list.slice().sort(function (a, b) { return b.version - a.version; }).map(function (x) {
      var key = jk(cur) + ':' + x.version, open = !!S.j.vopen[key], chans = {};
      x.activities.forEach(function (a) { chans[a.ActivityType] = 1; });
      var sending = x.activities.some(function (a) { return D.perfByObj[a.JourneyActivityObjectID]; });
      var tags = (x.version === cur.version ? ' ' + pill(t('current'), 'good') : '') + (sending ? ' ' + pill(t('email sent in 30 days'), 'info') : '');
      var tr = '<tr class="vrow' + (open ? ' open' : '') + '" data-act="toggle-v" data-id="' + esc(key) + '" tabindex="0" aria-expanded="' + open + '">' +
        '<td class="nowrap"><span class="caret">' + I.chevron + '</span><strong>v' + x.version + '</strong>' + tags + '</td>' +
        '<td>' + statusBadge(x.status) + '</td>' +
        '<td class="num">' + x.activities.length + '</td>' +
        '<td><div class="chips">' + Object.keys(chans).sort().map(channelChip).join('') + '</div></td>' +
        '<td class="nowrap">' + (fmtDay(x.created) || '\u2014') + '</td>' +
        '<td class="nowrap">' + (fmtDay(x.published) || '<span class="muted">\u2014</span>') + '</td>' +
        '<td class="nowrap">' + (fmtDate(x.modified) || '\u2014') + '</td></tr>';
      if (open) tr += '<tr class="vdetail"><td colspan="7">' + activitiesTable(x, null) + '</td></tr>';
      return tr;
    }).join('');
    return '<table class="sub vhist"><thead><tr><th>' + t('Version') + '</th><th>' + t('Status') + '</th><th class="num">' + t('Activities') + '</th><th>' + t('Channels') + '</th>' +
      '<th>' + t('Created') + '</th><th>' + t('Published') + '</th><th>' + t('Modified') + '</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function journeyDetail(v, hits) {
    var id = jk(v);
    loadHistory(id);
    var h = D.history[id], hist;
    if (!h || h.state === 'loading') hist = '<div class="vhist-state"><span class="spinner sm"></span>' + t('Loading versions\u2026') + '</div>';
    else if (h.state === 'error') hist = '<div class="vhist-state">' + t('Could not load the versions.') + ' <button class="btn btn-sm" data-act="retry-hist" data-id="' + esc(id) + '">' + t('Try again') + '</button></div>';
    else hist = versionsTable(v, h.list);
    return '<tr class="detail"><td colspan="8">' +
      '<div class="detail-title">' + t('Current version v{n} \u00b7 activities', { n: v.version }) + '</div>' + activitiesTable(v, hits) +
      '<div class="detail-title">' + t('Version history') + ' <span class="muted">' + plural(v.versionCount, '{n} version', '{n} versions') + ' \u00b7 ' + t('click a version to see its activities') + '</span></div>' + hist +
      '<p class="detail-foot">' + t('Journey ID') + ' <span class="mono">' + esc(v.journeyId) + '</span> \u00b7 ' + t('Version ID') + ' <span class="mono">' + esc(v.id) + '</span>' +
      (v.lastSeen ? ' \u00b7 ' + esc(t('Last seen in source {when}', { when: fmtDate(v.lastSeen) })) : '') + ' \u00b7 ' + t('Email metrics cover the last 30 days; other channels are not in the tracking Data Views.') + '</p></td></tr>';
  }

  function exportJourneysCsv() {
    var rows = journeyRows().rows;
    var sep = PT_LANG ? ';' : ',';   // Excel in pt-BR expects semicolons
    var cols = ['BU', 'JourneyName', 'VersionNumber', 'JourneyStatus', 'ActivityName', 'ActivityType', 'ActivityExternalKey',
      'JourneyActivityObjectID', 'JourneyCreatedDate', 'LastPublishedDate', 'ModifiedDate', 'JourneyID', 'VersionID'];
    var lines = [cols.join(sep)];
    rows.forEach(function (x) {
      (x.hits && x.hits.length ? x.hits : x.v.activities).forEach(function (a) {
        lines.push(cols.map(function (c) {
          var val = c === 'BU' ? x.v.bu : a[c];
          if (/Date$/.test(c)) { var d = parseDate(val); val = d ? isoDay(d) + ' ' + fmtTime(d) : ''; }
          val = String(val == null ? '' : val);
          return /[",;\r\n]/.test(val) ? '"' + val.replace(/"/g, '""') + '"' : val;
        }).join(sep));
      });
    });
    download((PT_LANG ? 'inventario-jornadas-' : 'journey-inventory-') + isoDay(D.generatedAt).replace(/-/g, '') + '.csv', '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
    toast(t('{n} activities exported', { n: fmtNum(lines.length - 1) }));
  }

  // -------------------------------------------------------------------------
  // Performance
  // -------------------------------------------------------------------------
  function performanceTab() {
    var f = S.p, st = {};
    D.perfRows.forEach(function (p) { if (!buOk(p.bu)) return; var x = f.by === 'journey' ? p.journeyStatus : p.status; if (x && x !== 'Unknown') st[x] = 1; });
    var statuses = Object.keys(st).sort();
    function fc(k) { return ' (' + fmtNum(performanceRows({ q: '', status: '', flag: k, sender: f.sender, by: f.by }).length) + ')'; }
    return '<div class="page-head"><div><h2>' + t('Email performance') + ' \u00b7 ' + periodLabel() + '</h2><p>' +
      t('Email sends and engagement of the journeys. WhatsApp, SMS and push are not counted.') + '</p></div>' +
      '<div class="head-controls">' + periodSelect() + '<div class="segmented" role="group" aria-label="' + esc(t('Group rows by')) + '">' +
      '<button data-act="pby" data-by="journey" aria-pressed="' + (f.by === 'journey') + '">' + t('By journey') + '</button>' +
      '<button data-act="pby" data-by="activity" aria-pressed="' + (f.by === 'activity') + '">' + t('By email') + '</button>' +
      '<button data-act="pby" data-by="bounce" aria-pressed="' + (f.by === 'bounce') + '">' + t('Bounce') + '</button></div></div></div>' +
      '<div id="cards"></div><section class="panel">' + (f.by === 'bounce' && !senderSelect() ? '' : '<div class="toolbar">' +
      (f.by === 'bounce' ? senderSelect() : searchBox('p.q', f.q, 'Journey, email or subject') +
      select('p.flag', f.flag, [['', t(f.by === 'journey' ? 'All journeys' : 'All emails')], ['any', t('With an alert') + fc('any')], ['bounce', t('High bounce') + fc('bounce')], ['unsub', t('High unsubscribes') + fc('unsub')]]
        .concat(D.extras.complaints ? [['complaint', t('High spam complaints') + fc('complaint')]] : []), 'Show') +
      select('p.status', f.status, [['', t('All statuses')]].concat(statuses.map(function (x) { return [x, x]; })), 'Journey status') + senderSelect()) +
      '<div class="right"><button class="btn btn-sm" data-act="reset" data-tab="p">' + t('Clear') + '</button></div></div>') +
      '<div id="results"></div></section>' +
      (f.by === 'bounce' ? '' : note(t('Rates below {n} sends are shown but never flagged. Open rates include machine opens (Apple Mail Privacy Protection), so read them as a trend, not an absolute. Spam complaints only come from providers that report them back (feedback loops); Gmail does not.', { n: fmtNum(RULES.minSendsForRates) })));
  }

  function perfStatusBadge(s) { return s === 'Unknown' ? '<span class="badge neutral" title="' + esc(t('Email not found in any journey version of the inventory, probably a deleted journey')) + '">' + esc(t('Not in inventory')) + '</span>' : statusBadge(s); }
  function performanceRows(f0) {
    var f = f0 || S.p, q = lc(f.q.trim());
    var emails = perfRowsFor().filter(function (p) {
      if (!buOk(p.bu)) return false;
      if (q && lc(p.journey).indexOf(q) < 0 && lc(p.activity).indexOf(q) < 0 && lc(p.subject).indexOf(q) < 0) return false;
      if (f.status && (f.by === 'journey' ? p.journeyStatus : p.status) !== f.status) return false;
      if (f.sender && p.fromEmail !== f.sender) return false;
      return true;
    });
    function flagOk(p) { return !f.flag || (f.flag === 'any' ? p.flagged : !!p[f.flag + 'Sev']); }
    if (f.by !== 'journey') return emails.filter(flagOk);
    // By journey: emails of every version that sent, summed; the row opens into versions and emails
    var g = {}, currentStatus = {};
    D.latest.forEach(function (v) { currentStatus[jk(v)] = v.status; });
    emails.forEach(function (p) {
      var k = p.journeyId || p.journey;
      var x = g[k] || (g[k] = { key: k, journey: p.journey, journeyId: p.journeyId, bu: p.bu, activity: null, versions: {}, emails: {}, emailRows: [], match: false,
        sends: 0, opens: 0, clicks: 0, bounces: 0, unsubs: 0, complaints: 0, hard: null, soft: null, block: null, lastSend: null });
      x.versions[p.version] = 1; x.emails[p.activity] = 1; x.emailRows.push(p);
      if (flagOk(p)) x.match = true;
      x.sends += p.sends; x.opens += p.opens; x.clicks += p.clicks; x.bounces += p.bounces; x.unsubs += p.unsubs; x.complaints += p.complaints;
      ['hard', 'soft', 'block'].forEach(function (c) { if (p[c] != null) x[c] = (x[c] || 0) + p[c]; });
      x.lastSend = maxDate(x.lastSend, p.lastSend);
    });
    return Object.keys(g).map(function (k) {
      var x = g[k];
      x.status = currentStatus[x.journeyId] || 'Unknown';
      x.nVersions = Object.keys(x.versions).length; x.nEmails = Object.keys(x.emails).length;
      return decorateRates(x);
    }).filter(function (x) { return !f.flag || x.match; });
  }
  var P_SORT = {
    name: function (p) { return p.activity || p.journey; }, status: function (p) { return p.status; },
    sends: function (p) { return p.sends; }, open: function (p) { return p.openRate; }, click: function (p) { return p.clickRate; },
    ctor: function (p) { return p.ctor; }, bounce: function (p) { return p.bounceRate; }, unsub: function (p) { return p.unsubRate; },
    complaint: function (p) { return p.complaintRate; },
    last: function (p) { return p.lastSend; }
  };

  // Metric cells shared by the email rows, the journey rows and the journey detail
  function bounceTip(p) {
    var rs = p.reasons || (p.emailRows ? mergeReasons(p.emailRows) : null);
    return [bounceMix(p), rs && rs.length ? t('Main reasons') + ': ' + reasonsShort(rs, p.bounces) : ''].filter(Boolean).join('\n');
  }
  function perfCells(p, showQ, w) {
    return '<td class="num">' + (w == null ? fmtNum(p.sends) : '<div class="bar-cell"><span>' + fmtNum(p.sends) + '</span><span class="bar-track" aria-hidden="true"><span class="bar-fill" style="width:' + w + 'px"></span></span></div>') + '</td>' +
      '<td class="num">' + fmtPct(p.openRate) + '</td>' +
      '<td class="num">' + fmtPct(p.clickRate) + '</td>' +
      '<td class="num">' + fmtPct(p.ctor) + '</td>' +
      '<td class="num">' + (bounceTip(p) ? '<span class="has-tip" data-tip="' + esc(t('Bounce') + '|' + bounceTip(p)) + '">' + rateCell(p.bounceRate, p.bounceSev, 2) + '</span>' : rateCell(p.bounceRate, p.bounceSev, 2)) + '</td>' +
      '<td class="num">' + rateCell(p.unsubRate, p.unsubSev, 2) + '</td>' +
      (showQ ? '<td class="num" title="' + esc(plural(p.complaints, '{n} complaint', '{n} complaints')) + '">' + rateCell(p.complaintRate, p.complaintSev, 3) + '</td>' : '') +
      '<td class="nowrap">' + (fmtDate(p.lastSend) || '\u2014') + '</td>';
  }
  // Journey row opened: its emails, grouped by version when more than one version sent in the window
  function perfJourneyDetail(x, showQ) {
    var byV = {};
    x.emailRows.forEach(function (p) { (byV[p.version] = byV[p.version] || []).push(p); });
    var vs = Object.keys(byV).map(Number).sort(function (a, b) { return b - a; });
    var heads = vs.length > 1 || (byV[vs[0]] && byV[vs[0]][0].isOld);
    var cols = showQ ? 9 : 8;
    var rows = vs.map(function (v) {
      var list = byV[v].slice().sort(function (a, b) { return b.sends - a.sends; }), p0 = list[0];
      return (heads ? '<tr class="vhead"><td colspan="' + cols + '"><strong>' + (isNaN(v) ? '\u2014' : 'v' + v) + '</strong> ' +
          (p0.isOld ? '' : pill(t('current'), 'good') + ' ') + perfStatusBadge(p0.status) + (p0.isOld ? ' ' + pill(t('older version with sends'), 'warn') : '') + '</td></tr>' : '') +
        list.map(function (p) {
          return '<tr><td class="name"><strong>' + brk(p.activity) + '</strong>' + (p.subject ? '<span class="sub">' + esc(p.subject) + '</span>' : '') +
            (senderLabel(p) ? '<span class="sub">' + esc(t('From') + ': ' + senderLabel(p)) + '</span>' : '') + '</td>' + perfCells(p, showQ, null) + '</tr>';
        }).join('');
    }).join('');
    return '<tr class="detail"><td colspan="' + (cols + 1) + '"><table class="sub"><thead><tr><th>' + t('Email') + '</th><th class="num">' + t('Sends') + '</th><th class="num">' + t('Opens') + '</th>' +
      '<th class="num">' + t('Click') + '</th><th class="num">CTOR</th><th class="num">' + t('Bounce') + '</th><th class="num">' + t('Unsub') + '</th>' +
      (showQ ? '<th class="num">' + t('Spam') + '</th>' : '') + '<th>' + t('Last send') + '</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="detail-foot">' + (heads ? t('Only versions that sent email in the last 30 days.') + ' ' : '') +
      '<button class="linklike" data-act="goto-journey" data-q="' + esc(x.journey) + '">' + t('See this journey in the inventory') + '</button></p></td></tr>';
  }

  // Senders (From e-mail of the send, from _Job) in the business units in view; the filter shows when there is more than one
  function senderOptions() {
    var sums = {};
    D.perfRows.forEach(function (p) { if (buOk(p.bu) && p.fromEmail) sums[p.fromEmail] = (sums[p.fromEmail] || 0) + p.sends; });
    return Object.keys(sums).sort(function (a, b) { return sums[b] - sums[a]; });
  }
  function senderSelect() {
    var list = senderOptions();
    if (S.p.sender && list.indexOf(S.p.sender) < 0) S.p.sender = '';
    if (list.length < 2 && !S.p.sender) return '';
    return select('p.sender', S.p.sender, [['', t('All senders')]].concat(list.map(function (x) { return [x, x]; })), 'Sender');
  }
  // ---- Bounce: what is causing the bounces of the last 30 days, where it concentrates and what to do
  // ---- Period filter (Performance): 30 days uses the 30-day data; 14, 7 and 1 (yesterday) sum the daily views
  function periodDays() { return +S.p.period || 30; }
  function dayKey(d) { return d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate(); }
  function ensurePeriodData() {
    if (periodDays() === 30 || D.periodData) return;
    D.periodData = { state: 'loading' };
    Promise.all([fetchView('performance_days'), fetchView('bounce_days').catch(function () { return null; })]).then(function (res) {
      var pd = { state: 'ready', perf: [], emailReasons: [], senderReasons: [], ref: {} };
      res[0].data.forEach(function (r) {
        var day = parseDate(r.EventDay), bu = buOf(r), refd = parseDate(r.RefreshedDate);
        if (!day) return;
        if (refd && (!pd.ref[bu] || refd > pd.ref[bu])) pd.ref[bu] = refd;
        pd.perf.push({ bu: bu, day: dayKey(day), obj: r.JourneyActivityObjectID, sends: +r.Sends || 0, opens: +r.UniqueOpens || 0, clicks: +r.UniqueClicks || 0,
          bounces: +r.Bounces || 0, hard: num(r.HardBounces), soft: num(r.SoftBounces), block: num(r.BlockBounces), unsubs: +r.Unsubscribes || 0, complaints: +r.Complaints || 0 });
      });
      ((res[1] && res[1].data) || []).forEach(function (r) {
        var day = parseDate(r.EventDay);
        if (!day) return;
        var x = { bu: buOf(r), day: dayKey(day), cat: r.BounceCategory || '-', sub: r.BounceSubcategory || '-', code: '-', bounces: +r.Bounces || 0, reason: r.SMTPBounceReason || '' };
        if (r.Domain === '*') { x.sender = r.FromEmail || ''; pd.senderReasons.push(x); }
        else if (r.JourneyActivityObjectID) { x.obj = r.JourneyActivityObjectID; pd.emailReasons.push(x); }
      });
      pd.cache = {};
      D.periodData = pd;
      renderTab();
    }).catch(function (e) {
      D.periodData = { state: 'error', message: (e && e.message) || '' };
      renderTab();
    });
  }
  // The days of the window for one business unit: the last N full days before the data refresh (today is partial)
  function periodWindow(bu) {
    var pd = D.periodData, ref = pd && pd.ref[bu], n = periodDays(), out = {};
    if (!ref) return out;
    for (var i = 1; i <= n; i++) { var d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - i, 12); out[dayKey(d)] = 1; }
    return out;
  }
  function inPeriod(x, wins) { var w = wins[x.bu] || (wins[x.bu] = periodWindow(x.bu)); return !!w[x.day]; }
  function periodLabel() {
    var n = periodDays();
    return n === 30 ? t('last 30 days') : n === 1 ? t('yesterday') : t('last {n} days', { n: n });
  }
  function periodRange() {
    var bus = Object.keys((D.periodData && D.periodData.ref) || {}), b = bus.filter(buOk)[0] || bus[0];
    if (!b) return '';
    var ref = D.periodData.ref[b], n = periodDays();
    var from = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - n, 12), to = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - 1, 12);
    function f(d) { return (d.getDate() < 10 ? '0' : '') + d.getDate() + '/' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1); }
    return n === 1 ? f(to) : f(from) + ' ' + t('to') + ' ' + f(to);
  }
  // Email rows for the period: the 30-day rows (journey, version, subject, sender...) with the metrics of the window
  function perfRowsFor() {
    var n = periodDays(), pd = D.periodData;
    if (n === 30 || !pd || pd.state !== 'ready') return D.perfRows;
    if (pd.cache[n]) return pd.cache[n];
    var wins = {}, acc = {}, rs = {};
    pd.perf.forEach(function (x) {
      if (!inPeriod(x, wins)) return;
      var a = acc[x.obj] || (acc[x.obj] = { sends: 0, opens: 0, clicks: 0, bounces: 0, unsubs: 0, complaints: 0, hard: null, soft: null, block: null });
      ['sends', 'opens', 'clicks', 'bounces', 'unsubs', 'complaints'].forEach(function (k) { a[k] += x[k]; });
      ['hard', 'soft', 'block'].forEach(function (k) { if (x[k] != null) a[k] = (a[k] || 0) + x[k]; });
    });
    pd.emailReasons.forEach(function (x) { if (inPeriod(x, wins)) (rs[x.obj] = rs[x.obj] || []).push(x); });
    var rows = [];
    D.perfRows.forEach(function (p) {
      var a = acc[p.obj];
      if (!a || !a.sends) return;
      var q = {};
      Object.keys(p).forEach(function (k) { q[k] = p[k]; });
      Object.keys(a).forEach(function (k) { q[k] = a[k]; });
      q.reasons = rs[p.obj] ? mergeReasons([{ reasons: rs[p.obj] }]) : null;
      rows.push(decorateRates(q));
    });
    pd.cache[n] = rows;
    return rows;
  }
  function periodPending() {
    if (periodDays() === 30) return null;
    var pd = D.periodData;
    if (!pd || pd.state === 'loading') return '<div class="empty">' + t('Loading the daily data\u2026') + '</div>';
    if (pd.state === 'error') return '<div class="empty">' + t('The daily data could not be loaded. Check that the performance-by-day query ran.') + (pd.message ? ' <span class="muted">(' + esc(pd.message) + ')</span>' : '') + '</div>';
    return null;
  }
  function periodNote() {
    var n = periodDays();
    if (n === 30) return '';
    return '<p class="period-note">' + t('Period: {r}.', { r: periodRange() }) + ' ' +
      (n === 1 ? t('Opens, clicks and soft bounces of yesterday can still arrive in the coming days, so these numbers tend to go up.') + ' '
        : t('Opens and soft bounces of the last days of the period can still arrive.') + ' ') +
      t('Alerts keep looking at 30 days.') + '</p>';
  }
  function periodSelect() {
    return select('p.period', String(S.p.period || '30'), [['30', t('Last 30 days')], ['14', t('Last 14 days')], ['7', t('Last 7 days')], ['1', t('Yesterday')]], 'Period');
  }

  function bounceKey(r) { return lc(reasonLabel(r)) + '|' + lc(bounceCatLabel(r.cat)); }
  var BOUNCE_ACTION = {
    address: 'The provider answered that the address does not exist. To see the contacts, check the _Bounce Data View.',
    domain: 'The domain was not found (it may be a typo or a provider that no longer exists). To see the contacts, check the _Bounce Data View.',
    full: 'The provider answered that the inbox is full. When it repeats for the same contact, it is usually an unused account. To see the contacts, check the _Bounce Data View.',
    block: 'The receiving server refused the mail. The reason is in the provider answer of each domain. To see the contacts, check the _Bounce Data View.',
    tech: 'Temporary failure or no answer from the receiving server; Marketing Cloud retries. See the answer of each domain; to see the contacts, check the _Bounce Data View.',
    none: 'Marketing Cloud did not classify the reason. See the answer of each domain; to see the contacts, check the _Bounce Data View.'
  };
  function bounceAction(r) {
    var sub = lc(r.sub), cat = lc(r.cat);
    if (sub === 'domain unknown') return BOUNCE_ACTION.domain;
    if (sub === 'mailbox full') return BOUNCE_ACTION.full;
    if (/^block/.test(cat)) return BOUNCE_ACTION.block;
    if (/^hard/.test(cat) || sub === 'user unknown' || sub === 'inactive account') return BOUNCE_ACTION.address;
    if (/^(soft|tech)/.test(cat)) return BOUNCE_ACTION.tech;
    return BOUNCE_ACTION.none;
  }
  function bounceData() {
    var sender = S.p.sender, tot = { sends: 0, bounces: 0, hard: 0, soft: 0, block: 0 }, jAgg = {};
    perfRowsFor().forEach(function (p) {
      if (!buOk(p.bu) || (sender && p.fromEmail !== sender)) return;
      tot.sends += p.sends; tot.bounces += p.bounces; tot.hard += p.hard || 0; tot.soft += p.soft || 0; tot.block += p.block || 0;
      var k = p.journeyId || p.journey, j = jAgg[k] || (jAgg[k] = { key: k, journey: p.journey, bu: p.bu, sends: 0, bounces: 0, rows: [] });
      j.sends += p.sends; j.bounces += p.bounces; j.rows.push(p);
    });
    // Reasons over all domains (Domain '*') from the bounce data; its own total keeps the shares consistent
    var withData = {}, rTot = 0, acc = {};
    function addReason(r) {
      var k = bounceKey(r), a = acc[k] || (acc[k] = { key: k, cat: r.cat, sub: r.sub, code: r.code, bounces: 0, reason: r.reason });
      a.bounces += r.bounces;
      if (!a.reason && r.reason) a.reason = r.reason;
    }
    if (periodDays() === 30) {
      D.domainParts.forEach(function (x) { if (buOk(x.bu) && (!sender || x.sender === sender)) { withData[x.bu] = 1; rTot += x.bounces; } });
      D.domainReasons.forEach(function (r) { if (r.domain === '*' && buOk(r.bu) && (!sender || r.sender === sender)) addReason(r); });
    } else {
      var wins = {};
      D.periodData.senderReasons.forEach(function (r) {
        if (!buOk(r.bu) || (sender && r.sender !== sender) || !inPeriod(r, wins)) return;
        withData[r.bu] = 1; rTot += r.bounces; addReason(r);
      });
    }
    var reasons = Object.keys(acc).map(function (k) { return acc[k]; }).sort(byBounces);
    var missing = D.bus.filter(function (b) { return buOk(b) && !withData[b] && (periodDays() === 30 || !D.periodData.senderReasons.some(function (r) { return r.bu === b; })); });
    var journeys = Object.keys(jAgg).map(function (k) { return jAgg[k]; }).filter(function (j) { return j.bounces; }).sort(byBounces);
    return { tot: tot, reasons: reasons, rTot: Math.max(rTot, sumBounces(reasons)), missing: missing, journeys: journeys };
  }
  // The domain only explains some reasons: domain unknown, blocks, technical and unclassified ones.
  // For bad addresses and full mailboxes the domain list just mirrors the size of each provider in the base.
  function domainMatters(r) {
    var sub = lc(r.sub), cat = lc(r.cat);
    return !(sub === 'mailbox full' || (/^hard/.test(cat) && sub !== 'domain unknown'));
  }
  function shortAnswer(s) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > 160 ? s.slice(0, 160) + '\u2026' : s; }
  function bounceDetail(r, data) {
    var sender = S.p.sender, dom = {}, jr = {}, dTot = 0, dSum = 0;
    // Domains only exist for 30 days: their share is of the 30-day total of this reason (the '*' rows), not of the period
    D.domainReasons.forEach(function (x) {
      if (bounceKey(x) !== r.key || !buOk(x.bu) || (sender && x.sender !== sender)) return;
      if (x.domain === '*') { dTot += x.bounces; return; }
      var d = dom[x.domain] || (dom[x.domain] = { name: x.domain, n: 0, top: 0, answer: '' });
      d.n += x.bounces; dSum += x.bounces;
      if (x.reason && x.bounces > d.top) { d.top = x.bounces; d.answer = x.reason; }
    });
    if (periodDays() === 30 || !dTot) dTot = periodDays() === 30 ? r.bounces : Math.max(dSum, 1);
    data.journeys.forEach(function (j) {
      var n = 0;
      j.rows.forEach(function (p) { (p.reasons || []).forEach(function (x) { if (bounceKey(x) === r.key) n += x.bounces; }); });
      if (n) jr[j.key] = { j: j, n: n };
    });
    var allD = Object.keys(dom).map(function (k) { return dom[k]; }).sort(function (a, b) { return b.n - a.n; });
    var topD = allD.slice(0, 5);
    var topJ = Object.keys(jr).map(function (k) { return jr[k]; }).sort(function (a, b) { return b.n - a.n; }).slice(0, 5);
    var showD = domainMatters(r);
    // Example: the answer of the biggest domain with one, which is more representative than a single sample of the reason
    var ex = allD.filter(function (d) { return d.answer && d.name !== '(none)' && d.name !== '(others)'; })[0];
    var exText = ex ? ex.answer : r.reason;
    function list(title, rows, label, base) {
      return '<div><div class="detail-title">' + t(title) + '</div>' + (rows.length
        ? '<table class="sub"><tbody>' + rows.map(function (x) {
            return '<tr><td class="name">' + label(x) + '</td><td class="num">' + fmtNum(x.n) + '</td><td class="num">' + fmtPct(ratio(x.n, base), 0) + '</td></tr>';
          }).join('') + '</tbody></table>'
        : '<p class="detail-foot">' + t('No detail for this reason.') + '</p>') + '</div>';
    }
    return '<tr class="detail"><td colspan="3"><div class="bounce-detail' + (showD ? '' : ' single') + '">' +
      list('In which journeys', topJ, function (x) {
        return '<button class="linklike" data-act="bounce-journey" data-q="' + esc(x.j.journey) + '" data-id="' + esc(x.j.key) + '">' + brk(x.j.journey) + '</button><span class="sub">' + buTag(x.j.bu) + '</span>';
      }, r.bounces) +
      (showD ? list(periodDays() === 30 ? 'In which domains' : 'In which domains (30 days)', topD, function (x) {
        return esc(domainLabel(x.name)) + (x.answer ? '<span class="sub answer">' + esc(shortAnswer(x.answer)) + '</span>' : '');
      }, dTot) : '') +
      '</div><div class="bounce-action"><strong>' + t('About this reason') + '</strong> ' + esc(t(bounceAction(r))) +
      '</div>' +
      // with the domain list each domain already shows its own answer
      (exText && !(showD && ex) ? '<p class="detail-foot">' + (ex ? t('Example of the provider answer ({d})', { d: ex.name }) : t('Example of the provider answer')) + ': <span class="muted">' + esc(shortAnswer(exText)) + '</span></p>' : '') +
      '</td></tr>';
  }
  function domainLabel(d) { return d === '(none)' ? t('(no domain)') : d === '(others)' ? t('Other domains') : d; }
  function bounceResults() {
    var f = S.p, data = bounceData(), tot = data.tot, b = tot.bounces || 0;
    var other = Math.max(0, b - tot.hard - tot.soft - tot.block), rate = ratio(b, tot.sends);
    var shown = data.reasons.slice(0, 10), rest = data.rTot - sumBounces(shown);
    var maxShare = shown.length ? shown[0].bounces / data.rTot : 0;
    var reasonsHtml = shown.length
      ? '<div class="table-wrap"><table class="grid"><thead><tr><th>' + t('Reason') + '</th><th>' + t('Share of the bounces') + '</th><th class="num">' + t('Bounces') + '</th></tr></thead><tbody>' +
        shown.map(function (r) {
          var share = ratio(r.bounces, data.rTot), open = !!f.open['r|' + r.key], w = maxShare ? Math.max(2, Math.round(share / maxShare * 160)) : 0;
          return '<tr class="row expandable' + (open ? ' open' : '') + '" data-act="toggle-p" data-id="r|' + esc(r.key) + '" tabindex="0" aria-expanded="' + open + '">' +
            '<td class="name"><span class="caret">' + I.chevron + '</span>' + esc(reasonLabel(r)) + '<span class="sub">' + esc(bounceCatLabel(r.cat)) + '</span></td>' +
            '<td><div class="bar-cell left"><span class="bar-track wide" aria-hidden="true"><span class="bar-fill" style="width:' + w + 'px"></span></span><span>' + fmtPct(share, 0) + '</span></div></td>' +
            '<td class="num">' + fmtNum(r.bounces) + '</td></tr>' + (open ? bounceDetail(r, data) : '');
        }).join('') +
        (rest > 0 ? '<tr class="row"><td class="name muted">' + t('Other reasons') + '</td><td class="muted">' + fmtPct(ratio(rest, data.rTot), 0) + '</td><td class="num muted">' + fmtNum(rest) + '</td></tr>' : '') +
        '</tbody></table></div>'
      : '<div class="empty">' + t(periodDays() === 30 ? 'Bounce reasons are not loaded for this business unit yet.' : 'No bounce reasons in this period.') + '</div>';
    var top = data.journeys.slice(0, 5);
    var whereHtml = top.length
      ? '<div class="panel-sub"><h3>' + t('Where it concentrates') + ' <span class="muted">' + t('journeys with the most bounces') + '</span></h3>' +
        '<table class="sub"><thead><tr><th>' + t('Journey') + '</th><th class="num">' + t('Share of the bounces') + '</th><th class="num">' + t('Bounces') + '</th><th class="num">' + t('Bounce rate') + '</th><th>' + t('Main reason') + '</th></tr></thead><tbody>' +
        top.map(function (j) {
          var mr = mergeReasons(j.rows)[0];
          return '<tr><td class="name"><button class="linklike" data-act="bounce-journey" data-q="' + esc(j.journey) + '" data-id="' + esc(j.key) + '">' + brk(j.journey) + '</button><span class="sub">' + buTag(j.bu) + '</span></td>' +
            '<td class="num">' + fmtPct(ratio(j.bounces, b), 0) + '</td><td class="num">' + fmtNum(j.bounces) + '</td>' +
            '<td class="num">' + rateCell(ratio(j.bounces, j.sends), j.sends >= RULES.minSendsForRates ? severity(ratio(j.bounces, j.sends), RULES.bounceWarn, RULES.bounceCrit) : null, 1) + '</td>' +
            '<td>' + (mr ? esc(reasonLabel(mr)) : '\u2014') + '</td></tr>';
        }).join('') + '</tbody></table></div>'
      : '';
    return {
      cards: '<div class="cards">' +
        kpi(t('Bounces'), fmtNum(b), t('{p} of the sends', { p: fmtPct(rate, 2) }), severity(rate, RULES.bounceWarn, RULES.bounceCrit)) +
        kpi(t('Permanent (hard)'), fmtPct(ratio(tot.hard, b), 0), plural(tot.hard, '{n} bounce', '{n} bounces')) +
        kpi(t('Temporary (soft)'), fmtPct(ratio(tot.soft, b), 0), plural(tot.soft, '{n} bounce', '{n} bounces')) +
        kpi(t('Blocking (block)'), fmtPct(ratio(tot.block, b), 0), plural(tot.block, '{n} bounce', '{n} bounces')) +
        kpi(t('Technical (other)'), fmtPct(ratio(other, b), 0), plural(other, '{n} bounce', '{n} bounces')) +
        '</div>',
      body: periodNote() + '<div class="panel-sub first"><h3>' + t('What is causing the bounces') + ' <span class="muted">' + t('open a reason to see the journeys and details') + '</span></h3></div>' +
        reasonsHtml + whereHtml +
        (data.missing.length ? '<p class="detail-foot pad">' + t('No bounce reasons for: {b}. They appear once the bounce query runs in that business unit.', { b: data.missing.join(', ') }) + '</p>' : '') +
        '<p class="detail-foot pad">' + t('The reasons are the bounce category and subcategory recorded by Marketing Cloud.') + '</p>'
    };
  }

  function performanceResults() {
    var pending = periodPending();
    if (pending) return { cards: '', body: pending };
    if (S.p.by === 'bounce') return bounceResults();
    var res = performanceResults30();
    res.body = periodNote() + res.body;
    return res;
  }
  function performanceResults30() {
    var f = S.p, rows = sortBy(performanceRows(), P_SORT[f.sort.k] || P_SORT.sends, f.sort.d);
    var tot = { sends: 0, opens: 0, clicks: 0, bounces: 0, unsubs: 0, complaints: 0, hard: null, soft: null, block: null };
    rows.forEach(function (p) {
      tot.sends += p.sends; tot.opens += p.opens; tot.clicks += p.clicks; tot.bounces += p.bounces; tot.unsubs += p.unsubs; tot.complaints += p.complaints;
      ['hard', 'soft', 'block'].forEach(function (c) { if (p[c] != null) tot[c] = (tot[c] || 0) + p[c]; });
    });
    var showQ = D.extras.complaints;
    decorateRates(tot);
    var flagged = rows.filter(function (p) { return p.flagged; }).length;
    var maxSends = rows.reduce(function (m, p) { return Math.max(m, p.sends); }, 0);
    var byJourney = f.by === 'journey';
    var body = pageSlice('p', rows).map(function (p) {
      var w = maxSends ? Math.max(2, Math.round(p.sends / maxSends * 90)) : 0;
      var open = byJourney && !!f.open[p.key];
      return (byJourney
          ? '<tr class="row expandable' + (open ? ' open' : '') + '" data-act="toggle-p" data-id="' + esc(p.key) + '" tabindex="0" aria-expanded="' + open + '">' +
            '<td class="name"><span class="caret">' + I.chevron + '</span>' + brk(p.journey) + '<span class="sub">' + buTag(p.bu) + ' ' + plural(p.nEmails, '{n} email', '{n} emails') + ' \u00b7 ' + plural(p.nVersions, '{n} version with sends', '{n} versions with sends') + '</span></td>'
          : '<tr class="row"><td class="name">' + brk(p.activity) + (p.isOld ? ' ' + pill(t('older version'), 'warn') : '') +
            (p.subject ? '<span class="sub subj" title="' + esc(t('Subject') + ': ' + p.subject + (p.fromName || p.fromEmail ? '\n' + t('From') + ': ' + p.fromName + (p.fromEmail ? ' <' + p.fromEmail + '>' : '') : '')) + '">' + esc(p.subject) + '</span>' : '') +
            '<span class="sub">' + buTag(p.bu) + ' ' + brk(p.journey) + (p.version ? ' \u00b7 v' + p.version : '') + '</span></td>') +
        '<td>' + perfStatusBadge(p.status) + '</td>' + perfCells(p, showQ, w) + '</tr>' + (open ? perfJourneyDetail(p, showQ) : '');
    }).join('');

    return {
      cards: '<div class="cards">' +
        kpi(t('Sends'), fmtNum(tot.sends), plural(rows.length, byJourney ? '{n} journeys' : '{n} emails', byJourney ? '{n} journeys' : '{n} emails')) +
        kpi(t('Open rate'), fmtPct(tot.openRate), t('Unique opens / sends')) +
        kpi(t('Click rate'), fmtPct(tot.clickRate), 'CTOR ' + fmtPct(tot.ctor)) +
        kpi(t('Bounce rate'), fmtPct(tot.bounceRate, 2), bounceMix(tot) || t('Warning at {x}', { x: fmtPct(RULES.bounceWarn, 0) }), severity(tot.bounceRate, RULES.bounceWarn, RULES.bounceCrit)) +
        kpi(t('Unsubscribe rate'), fmtPct(tot.unsubRate, 2), t('Warning at {x}', { x: fmtPct(RULES.unsubWarn, 1) }), severity(tot.unsubRate, RULES.unsubWarn, RULES.unsubCrit)) +
        (showQ ? kpi(t('Spam complaints'), fmtPct(tot.complaintRate, 3), plural(tot.complaints, '{n} complaint', '{n} complaints'), severity(tot.complaintRate, RULES.complaintWarn, RULES.complaintCrit)) : '') +
        '</div>',
      body: rows.length
        ? '<div class="table-wrap"><table class="grid"><thead><tr>' +
          th('p', 'name', byJourney ? 'Journey' : 'Email') + th('p', 'status', 'Status') + th('p', 'sends', 'Sends', 'num') +
          th('p', 'open', 'Opens', 'num') + th('p', 'click', 'Click', 'num') + th('p', 'ctor', 'CTOR', 'num') +
          th('p', 'bounce', 'Bounce', 'num') + th('p', 'unsub', 'Unsub', 'num') + (showQ ? th('p', 'complaint', 'Spam', 'num') : '') + th('p', 'last', 'Last send') +
          '</tr></thead><tbody>' + body + '</tbody></table></div>' + pager('p', rows.length)
        : '<div class="empty">' + t('No emails match these filters.') + '</div>'
    };
  }

  // -------------------------------------------------------------------------
  // Automations
  // -------------------------------------------------------------------------
  function automationsTab() {
    var f = S.a;
    function ac(k) { return ' (' + fmtNum(automationList({ q: '', filter: k }).length) + ')'; }
    return '<div class="page-head"><div><h2>' + t('Automation runs \u00b7 last 30 days') + '</h2><p>' +
      t('Every automation in the business unit: 30 days at a glance, run details for the last {n} days.', { n: D.runsWindowDays }) + '</p></div>' +
      '<div class="segmented" role="group" aria-label="' + esc(t('View')) + '">' +
      '<button data-act="aview" data-view="grid" aria-pressed="' + (f.view === 'grid') + '">' + t('Daily grid') + '</button>' +
      '<button data-act="aview" data-view="list" aria-pressed="' + (f.view === 'list') + '">' + t('List') + '</button></div></div>' +
      '<div id="cards"></div><section class="panel"><div class="toolbar">' +
      searchBox('a.q', f.q, 'Automation name or key') +
      select('a.filter', f.filter, [['all', t('All automations') + ac('all')], ['failed', t('Failed in 7 days') + ac('failed')], ['skipped', t('Skipped in 7 days') + ac('skipped')], ['slow', t('Slower or near the limit') + ac('slow')], ['idle', t('No runs for {n}+ days', { n: RULES.overdueAlertMaxDays }) + ac('idle')]], 'Show') +
      '<div class="right"><button class="btn btn-sm" data-act="reset" data-tab="a">' + t('Clear') + '</button></div></div>' +
      '<div id="results"></div></section>' +
      note(t('Times in Bras\u00edlia. Schedules are inferred from the run history.'));
  }
  function automationList(f0) {
    var f = f0 || S.a, q = lc(f.q.trim());
    return D.automations.filter(function (a) {
      if (!buOk(a.bu)) return false;
      if (q && lc(a.name).indexOf(q) < 0 && lc(a.key).indexOf(q) < 0) return false;
      if (f.filter === 'failed') return a.fails7.length > 0;
      if (f.filter === 'skipped') return a.skips7.length > 0;
      if (f.filter === 'slow') return !!(a.slower || a.riskRun);
      if (f.filter === 'idle') return !!a.idle;
      return true;
    });
  }
  var A_SORT = {
    name: function (a) { return a.name; }, bu: function (a) { return a.bu; }, last: function (a) { return a.lastSched; },
    avg: function (a) { return a.avgDur; }, max: function (a) { return a.maxDur; }, runs: function (a) { return a.runs30; },
    fails: function (a) { return a.fails7.length; }, skips: function (a) { return a.skips7.length; },
    // default: failed in 24h first, then failed in 7 days, then by name
    risk: function (a) { return ('000' + (999 - Math.min(a.fails24.length, 999))).slice(-3) + ('000' + (999 - Math.min(a.fails7.length, 999))).slice(-3) + lc(a.name); }
  };

  function automationsResults() {
    var f = S.a, list = sortBy(automationList(), A_SORT[f.sort.k] || A_SORT.name, f.sort.d);
    var scope = D.automations.filter(function (a) { return buOk(a.bu); });
    var runs = 0, ok = 0, err = 0, fail24 = 0, skip7 = 0, running = 0;
    scope.forEach(function (a) {
      runs += a.runs30; ok += a.complete30; err += a.errors30; fail24 += a.fails24.length; skip7 += a.skips7.length; running += a.running;
    });

    // Run history grid: one cell per automation per day (worst status of the day)
    var today = startOfDay(D.now), days = [];
    for (var i = 29; i >= 0; i--) days.push(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i));
    var gridRows = list.map(function (a) {
      var cells = days.map(function (d) {
        var c = a.days[isoDay(d)] || { runs: 0, complete: 0, error: 0, skipped: 0, running: 0 };
        var cls = c.error ? 'err' : c.skipped ? 'skip' : c.running ? 'run' : c.complete ? 'ok' : '';
        var sym = c.error ? '\u00d7' : c.skipped ? '\u2013' : '';
        var label = WEEKDAYS[d.getDay()] + ' ' + fmtShort(d) + ' \u00b7 ' + (c.runs
          ? plural(c.runs, '{n} run', '{n} runs') +
            (c.complete ? ' \u00b7 ' + t('{n} complete', { n: c.complete }) : '') + (c.error ? ' \u00b7 ' + t('{n} failed', { n: c.error }) : '') +
            (c.skipped ? ' \u00b7 ' + t('{n} skipped', { n: c.skipped }) : '') + (c.running ? ' \u00b7 ' + t('{n} running', { n: c.running }) : '')
          : t('no runs'));
        return '<span class="cell ' + cls + '" role="img" aria-label="' + esc(label) + '" data-tip="' + esc(a.name + '|' + label) + '">' + sym + '</span>';
      }).join('');
      return '<div class="rg-name" role="button" tabindex="0" data-act="agrid-open" data-id="' + esc(a.bu + '|' + a.name) + '" title="' + esc(a.name + ' \u00b7 ' + t('See runs')) + '">' + buTag(a.bu) + esc(a.name) + '</div><div class="rg-cells">' + cells + '</div>' +
        '<div class="rg-last">' + (a.last ? runBadge(a.last.status) + ' ' + esc(ago(a.last.sched, D.now)) : '\u2014') + '</div>';
    }).join('');

    var body = list.map(function (a) {
      var id = a.bu + '|' + a.name, open = !!f.open[id];
      var tr = '<tr class="row expandable' + (open ? ' open' : '') + '" data-act="toggle-a" data-id="' + esc(id) + '" tabindex="0" aria-expanded="' + open + '">' +
        '<td class="name"><span class="caret">' + I.chevron + '</span>' + brk(a.name) + '<span class="sub mono">' + brk(a.key) + '</span></td>' +
        '<td>' + buTag(a.bu) + '</td>' +
        '<td class="nowrap">' + esc(scheduleLabel(a.plan)) + (a.weekdaysOnly ? ' <span class="muted">' + t('(weekdays)') + '</span>' : '') + '</td>' +
        '<td class="nowrap">' + (a.last ? runBadge(a.last.status) + '<span class="cell-sub">' + esc(fmtDate(a.last.sched)) + '</span>' : '\u2014') + '</td>' +
        '<td class="num">' + (a.slower ? '<span class="flag warning" title="' + esc(t('Month average {b}', { b: fmtDuration(a.baseAvg) })) + '">' + I.warning + fmtDuration(a.avgDur) + '</span>' : fmtDuration(a.avgDur)) + '</td>' +
        '<td class="num hide-lg">' + fmtDuration(a.maxDur) + '</td>' +
        '<td class="num">' + fmtNum(a.runs30) + '</td>' +
        '<td class="num">' + (a.fails7.length ? '<span class="flag critical">' + I.critical + a.fails7.length + '</span>' : '0') + '</td>' +
        '<td class="num">' + (a.skips7.length ? '<span class="flag warning">' + I.warning + a.skips7.length + '</span>' : '0') + '</td></tr>';
      if (open) tr += automationDetail(a);
      return tr;
    }).join('');

    return {
      cards: '<div class="cards">' +
        kpi(t('Automations'), fmtNum(scope.length), t('Monitored in this view')) +
        kpi(t('Runs'), fmtNum(runs), t('Last 30 days')) +
        kpi(t('Success rate'), fmtPct(ratio(ok, ok + err), 1), t('{n} failed runs', { n: fmtNum(err) })) +
        kpi(t('Failed \u00b7 24h'), fmtNum(fail24), t('Runs with status Error'), fail24 ? 'critical' : null) +
        kpi(t('Skipped \u00b7 7d'), fmtNum(skip7), t('Previous run still active'), skip7 ? 'warning' : null) +
        kpi(t('Running now'), fmtNum(running), t('At snapshot time')) +
        '</div>',
      body: !list.length ? '<div class="empty">' + t('No automations match these filters.') + '</div>'
        : f.view === 'grid'
        ? '<div class="panel-body"><div class="run-grid">' +
          '<div class="rg-head">' + t('Automation') + '</div><div class="rg-axis"><span>' + fmtShort(days[0]) + '</span><span>' + fmtShort(days[15]) + '</span><span>' + t('Today') + '</span></div><div class="rg-head rg-headlast">' + t('Last run') + '</div>' +
          gridRows + '</div>' +
          '<div class="legend" style="margin-top:14px"><span><i class="cell ok"></i>' + t('All runs complete') + '</span><span><i class="cell skip">\u2013</i>' + t('At least one skipped') + '</span>' +
          '<span><i class="cell err">\u00d7</i>' + t('At least one failed') + '</span><span><i class="cell run"></i>' + t('Running') + '</span><span><i class="cell"></i>' + t('No run') + '</span></div></div>'
        : '<div class="table-wrap"><table class="grid"><thead><tr>' +
          th('a', 'name', 'Automation') + th('a', 'bu', 'BU') + '<th>' + t('Schedule') + '</th>' + th('a', 'last', 'Last run') +
          th('a', 'avg', 'Avg \u00b7 7d', 'num') + th('a', 'max', 'Max \u00b7 7d', 'num hide-lg') + th('a', 'runs', 'Runs \u00b7 30d', 'num') +
          th('a', 'fails', 'Failed \u00b7 7d', 'num') + th('a', 'skips', 'Skipped \u00b7 7d', 'num') +
          '</tr></thead><tbody>' + body + '</tbody></table></div>'
    };
  }

  function automationDetail(a) {
    var steps = D.extras.steps;
    var rows = a.runs.slice(0, 15).map(function (r) {
      return '<tr><td class="nowrap">' + esc(fmtDate(r.sched)) + '</td><td class="nowrap">' + esc(r.start ? fmtTime(r.start) : '\u2014') + '</td>' +
        '<td class="nowrap">' + esc(r.end ? fmtTime(r.end) : '\u2014') + '</td><td class="num">' + fmtDuration(r.dur) + '</td><td>' + runBadge(r.status) + '</td>' +
        (steps ? '<td>' + (r.slowStep ? '<span class="mono">' + esc(r.slowStep) + '</span> <span class="muted nowrap">' + fmtDuration(r.slowSec) + '</span>' +
          (r.qStep && r.qSec >= RULES.queryStepWarnMinutes * 60 && r.qStep !== r.slowStep ? '<div class="err-text">' + esc(r.qStep) + ' ' + fmtDuration(r.qSec) + '</div>' : '') : '<span class="muted">\u2014</span>') + '</td>' : '') +
        '<td>' + (r.error ? '<span class="mono">' + esc(r.step) + '</span><div class="err-text">' + esc(r.error) + '</div>' : '<span class="muted">\u2014</span>') + '</td></tr>';
    }).join('');
    var base = a.baseAvg != null ? '<p class="detail-foot">' + t('Average {a} in the last {n} days \u00b7 {b} in the rest of the month.', { a: fmtDuration(a.avgDur), n: RULES.longRunDays, b: fmtDuration(a.baseAvg) }) + '</p>' : '';
    return '<tr class="detail"><td colspan="9">' + (rows
      ? '<table class="runs-list"><thead><tr><th>' + t('Scheduled') + '</th><th>' + t('Start') + '</th><th>' + t('End') + '</th><th>' + t('Duration') + '</th><th>' + t('Status') + '</th>' +
        (steps ? '<th>' + t('Slowest step') + '</th>' : '') + '<th>' + t('Failed step / error') + '</th></tr></thead><tbody>' +
        rows + '</tbody></table><p class="detail-foot">' + t('Last {a} of {n} runs in the last {d} days.', { a: Math.min(15, a.runs.length), n: a.runs.length, d: D.runsWindowDays }) + '</p>' + base
      : '<p class="detail-foot">' + t('No runs in the last {d} days.', { d: D.runsWindowDays }) + '</p>') + '</td></tr>';
  }

  // -------------------------------------------------------------------------
  // Alerts
  // -------------------------------------------------------------------------
  function alertsTab() {
    return '<div class="page-head"><div><h2>' + t('Alerts') + '</h2><p>' +
      t('Grouped by rule. Open a group to see each item.') + '</p></div></div>' +
      '<div id="cards"></div><section class="panel">' + alertsToolbar() + '<div id="results"></div></section>' +
      cleanupPanel() + rulesPanel();
  }

  function cleanupPanel() {
    var items = D.cleanup.map(function (c) { var l = c.items.filter(function (x) { return buOk(x.bu); }); return { c: c, n: l.length, list: l }; }).filter(function (x) { return x.n; });
    return '<section class="panel" id="cleanup"><div class="panel-head"><div><h3>' + t('Inventory cleanup') + '</h3><p>' +
      t('Not urgent, but they make the inventory and the reports harder to read. Each list opens filtered in its tab.') + '</p></div></div>' +
      '<div class="panel-body">' + (items.length ? '<div class="cleanup-list">' + items.map(function (x) {
        return '<div class="cleanup-item"><div class="cleanup-count">' + fmtNum(x.n) + '</div><div><strong>' + esc(t(x.c.title, x.c.p)) + '</strong><p>' + esc(t(x.c.desc, x.c.p)) + '</p>' +
          ((CLEANUP_INFO[x.c.key] || {}).tab === 'inline'
            ? '<p class="cleanup-names">' + x.list.slice().sort(function (a, b) { return b.sends - a.sends; }).map(function (d) {
                return buTag(d.bu) + ' ' + esc(d.name) + ' <span class="muted">' + fmtPct(d.rate, 0) + ' \u00b7 ' + plural(d.sends, '{n} send', '{n} sends') + '</span>'; }).join('<br>') + '</p></div></div>'
            : '</div><button class="btn btn-sm" data-act="cleanup-go" data-key="' + esc(x.c.key) + '">' + t('See the list') + '</button></div>');
      }).join('') + '</div>' : '<div class="empty">' + t('Nothing to clean up.') + '</div>') + '</div></section>';
  }

  function rulesPanel() {
    var R = RULES;
    function code(x) { return '<code>' + x + '</code>'; }
    var alerts = [
      ['Stale data', t('a dashboard dataset not refreshed for more than {h}h', { h: code(R.dataStaleHours) })],
      ['Automation failure', t('critical: any failed run in the last {h}h; warning: {n}+ failed runs in {d} days', { h: code(R.failureWindowHours), n: code(R.repeatedFailures), d: R.repeatedFailureDays })],
      ['Skipped runs', t('{n}+ in {d} days (the run did not start because the previous one was still running)', { n: code(R.skippedRuns), d: R.skippedDays })],
      ['Getting slower', t('the average of the last {d} days is {f}\u00d7 the rest of the month or more, and {m} min or more', { d: R.longRunDays, f: code(PT_LANG ? String(R.slowerFactor).replace('.', ',') : R.slowerFactor), m: code(R.slowerMinMinutes) })],
      ['Query near the limit', t('a query or script step took {m} min or more (Marketing Cloud stops it at 30 min)', { m: code(R.queryStepWarnMinutes) })],
      ['Overdue', t('no run for more than {f}\u00d7 its usual interval and more than its longest pause of the last week (weekends do not count for weekday-only automations); after {d} days it moves to cleanup', { f: code(R.overdueFactor), d: code(R.overdueAlertMaxDays) })],
      ['Bounce rate', t('\u2265 {w} warning, \u2265 {c} critical, min. {n} sends per email, one alert per journey', { w: code(fmtPct(R.bounceWarn, 0)), c: code(fmtPct(R.bounceCrit, 0)), n: fmtNum(R.minSendsForRates) })],
      ['Unsubscribe rate', t('\u2265 {w} warning, \u2265 {c} critical, min. {n} sends per email, one alert per journey', { w: code(fmtPct(R.unsubWarn, 1)), c: code(fmtPct(R.unsubCrit, 1)), n: fmtNum(R.minSendsForRates) })],
      ['Spam complaints', t('\u2265 {w} warning, \u2265 {c} critical, min. {n} sends and {q} complaints per email, one alert per journey', { w: code(fmtPct(R.complaintWarn, 1)), c: code(fmtPct(R.complaintCrit, 1)), n: fmtNum(R.minSendsForRates), q: code(R.minComplaints) })],
      ['Provider blocking', t('the domain refused (block bounce) {w}+ of the journey emails sent to it ({c}+ is critical), min. {n} sends', { w: code(fmtPct(R.bounceWarn, 0)), c: code(fmtPct(R.bounceCrit, 0)), n: fmtNum(R.minSendsForRates) })],
      ['Stopped sending email', t('running journey with an email that kept sending for {c}+ days, and no email sent for {n}+ days', { c: code(R.continuousDays), n: code(R.silentRunningDays) })],
      ['Draft on a running version', t('draft untouched for {a} to {b} days on top of a running version', { a: code(R.staleDraftDays), b: code(R.draftAlertMaxDays) })]
    ];
    var cleanup = [
      ['No recent email', t('running journey with emails and no email sent in 30 days, or a campaign that sent everything in a few days and has sent nothing for {n}+ days', { n: code(R.silentRunningDays) })],
      ['Never published', t('only version is a draft untouched for {n}+ days', { n: code(R.staleDraftDays) })],
      ['Forgotten drafts', t('draft on top of a published version, untouched for {n}+ days and not in the alert above', { n: code(R.staleDraftDays) })],
      R.versionSprawl ? ['Many versions', t('{n}+ versions of one journey', { n: code(R.versionSprawl) })] : null,
      ['Removed from source', t('the version has been missing from the _Journey Data View for {h}h (probably deleted)', { h: code(R.removedFromSourceHours) })],
      ['Stopped automations', t('no run for {n}+ days', { n: code(R.overdueAlertMaxDays) })],
      ['Almost every email bounces', t('{p}+ of the journey emails sent to the domain bounced (checked for the 40 largest domains and those with 100+ bounces)', { p: code(fmtPct(R.deadDomainRate, 0)) })]
    ].filter(Boolean);
    function list(rows) { return '<ul class="rules">' + rows.map(function (r) { return '<li><strong>' + esc(t(r[0])) + '</strong> \u00b7 ' + r[1] + '</li>'; }).join('') + '</ul>'; }
    return '<section class="panel"><div class="panel-head"><div><h3>' + t('Rules') + '</h3><p>' + t('What each check looks at.') + '</p></div></div><div class="panel-body">' +
      '<div class="detail-title">' + t('Alerts') + '</div>' + list(alerts) +
      '<div class="detail-title">' + t('Cleanup') + '</div>' + list(cleanup) + '</div></section>';
  }

  function alertScope() { return D.alerts.filter(function (a) { return buOk(a.bu); }); }
  function alertsToolbar() {
    var f = S.al, cats = {};
    alertScope().forEach(function (a) { cats[a.cat] = (cats[a.cat] || 0) + 1; });
    return '<div class="toolbar">' + searchBox('al.q', f.q, 'Journey, email or automation') +
      '<div class="segmented" role="group" aria-label="' + esc(t('Category')) + '">' + ['all'].concat(Object.keys(cats).sort()).map(function (c) {
        return '<button data-act="alcat" data-cat="' + esc(c) + '" aria-pressed="' + (f.cat === c) + '">' + esc(c === 'all' ? t('All') : t(CAT_LABEL[c] || c)) + (c !== 'all' ? ' \u00b7 ' + cats[c] : '') + '</button>';
      }).join('') + '</div>' +
      '<div class="right"><button class="btn btn-sm" data-act="reset" data-tab="al">' + t('Clear') + '</button></div></div>';
  }

  function alertsResults() {
    var f = S.al, q = lc(f.q.trim());
    var scope = alertScope();
    var counts = { critical: 0, warning: 0 };
    scope.forEach(function (a) { counts[a.sev] = (counts[a.sev] || 0) + 1; });
    var cleanupTotal = 0;
    D.cleanup.forEach(function (c) { cleanupTotal += c.items.filter(function (x) { return buOk(x.bu); }).length; });
    var list = scope.filter(function (a) {
      return (f.sev === 'all' || a.sev === f.sev) && (f.cat === 'all' || a.cat === f.cat) &&
        (!q || lc(a.entity).indexOf(q) >= 0 || lc(a.title).indexOf(q) >= 0 || lc(a.detail).indexOf(q) >= 0);
    });
    var groups = {};
    list.forEach(function (a) {
      var g = groups[a.rule] || (groups[a.rule] = { rule: a.rule, items: [], sev: 'warning', crit: 0 });
      g.items.push(a);
      if (a.sev === 'critical') { g.sev = 'critical'; g.crit++; }
    });
    var gl = Object.keys(groups).map(function (k) { return groups[k]; })
      .sort(function (x, y) { return SEV_ORDER[x.sev] - SEV_ORDER[y.sev] || y.items.length - x.items.length; });
    var openAll = !!q || f.sev !== 'all' || gl.length <= 2;
    var tiles = ['critical', 'warning'].map(function (s) {
      return '<button class="card" data-act="alsev" data-sev="' + s + '" aria-pressed="' + (f.sev === s) + '"><div class="label"><span class="flag ' + s + '">' + sevIcon(s) + '</span>' + sevLabel(s) + '</div><div class="value">' + fmtNum(counts[s] || 0) + '</div></button>';
    }).join('') +
      '<button class="card" data-act="scroll-cleanup"><div class="label">' + I.info + t('Cleanup') + '</div><div class="value">' + fmtNum(cleanupTotal) + '</div><div class="hint">' + t('Not urgent \u00b7 see below') + '</div></button>';
    function card(a) {
      return '<article class="alert ' + a.sev + '"><div class="sev">' + sevIcon(a.sev) + '</div><div>' +
        '<h4><span class="sev-label">' + sevLabel(a.sev) + '</span>' + esc(a.title) + '</h4>' +
        '<div class="entity">' + buTag(a.bu) + ' ' + brk(a.entity) + '</div><div class="detail">' + esc(a.detail) + '</div></div>' +
        '<div class="actions"><button class="btn btn-sm" data-act="goto" data-id="' + a.id + '">' + t('Open') + '</button></div></article>';
    }
    var body = gl.map(function (g) {
      var open = openAll || (S.al.open[g.rule] != null ? S.al.open[g.rule] : g.sev === 'critical');
      var mix = g.crit && g.crit < g.items.length ? ' <span class="al-group-mix">' + t('{c} critical \u00b7 {w} warning', { c: g.crit, w: g.items.length - g.crit }) + '</span>' : '';
      return '<section class="al-group ' + g.sev + '"><button class="al-group-head" data-act="algroup" data-rule="' + esc(g.rule) + '" aria-expanded="' + open + '">' +
        '<span class="caret">' + I.chevron + '</span><span class="sev-dot">' + sevIcon(g.sev) + '</span>' +
        '<span class="al-group-title">' + esc(t((RULE_INFO[g.rule] || {}).title || g.rule)) + mix + '</span>' +
        '<span class="al-group-count">' + fmtNum(g.items.length) + '</span></button>' +
        (open ? '<div class="alert-list">' + g.items.map(card).join('') + '</div>' : '') + '</section>';
    }).join('');
    return {
      cards: '<div class="cards">' + tiles + '</div>',
      body: '<div class="panel-body">' + (gl.length ? '<div class="al-groups">' + body + '</div>'
        : '<div class="empty">' + (scope.length ? t('No alerts match these filters.') : t('No alerts. Everything is within thresholds.')) + '</div>') + '</div>'
    };
  }

  // -------------------------------------------------------------------------
  // Actions
  // -------------------------------------------------------------------------
  function setTab(tab) {
    if (TABS.indexOf(tab) < 0) tab = 'journeys';
    S.tab = tab;
    try { history.replaceState(null, '', '#' + tab); } catch (e) { /* sandboxed iframe */ }
    renderNav();
    renderTab();
  }

  function goto(link) {
    if (!link) return;
    if (link.tab === 'journeys') {
      S.j = freshState().j; S.j.q = link.q || ''; S.j.flag = link.flag || '';
      var match = D.latest.filter(function (v) { return v.name === link.q; });
      if (match.length === 1) S.j.open[match[0].id] = true;
    } else if (link.tab === 'performance') {
      S.p = freshState().p; S.p.q = link.q;
      if (link.by) { S.p.by = link.by; if (link.open) S.p.open[link.open] = true; }
      var keys = {};
      D.perfRows.forEach(function (p) { if (p.journey === link.q || p.activity === link.q) keys[p.journeyId || p.journey] = 1; });
      if (!link.by && Object.keys(keys).length === 1) S.p.open[Object.keys(keys)[0]] = true;
    } else if (link.tab === 'automations') {
      S.a = freshState().a; S.a.view = 'list'; S.a.q = link.q; if (link.open) S.a.open[link.open] = true;
    }
    setTab(link.tab);
    window.scrollTo(0, 0);
  }

  function setModel(path, value) {
    var parts = path.split('.'), obj = S[parts[0]];
    if (parts[1] === 'size') value = +value;
    obj[parts[1]] = value;
    if (parts[1] !== 'page') obj.page = 1;
  }

  function onClick(e) {
    var el = e.target.closest('[data-act]');
    if (!el || !root.contains(el)) return;
    var act = el.getAttribute('data-act');
    switch (act) {
      case 'tab': setTab(el.dataset.tab); break;
      case 'bu': S.bu = el.dataset.bu; S.j.page = S.p.page = 1; renderNav(); renderTab(); break;
      case 'logout': logout(); break;
      case 'sort': {
        var st = S[el.dataset.tab].sort, k = el.dataset.key;
        if (st.k === k) st.d = -st.d; else { st.k = k; st.d = /^(name|bu|status)$/.test(k) ? 1 : -1; }
        S[el.dataset.tab].page = 1;
        renderResults();
        break;
      }
      case 'page': S[el.dataset.tab].page += +el.dataset.dir; renderResults(); break;
      case 'jgroup': S.j.group = S.j.group === el.dataset.group ? 'all' : el.dataset.group; S.j.page = 1; renderResults(); break;
      case 'toggle-j': S.j.open[el.dataset.id] = !S.j.open[el.dataset.id]; renderResults(); break;
      case 'toggle-v': S.j.vopen[el.dataset.id] = !S.j.vopen[el.dataset.id]; renderResults(); break;
      case 'retry-hist': delete D.history[el.dataset.id]; renderResults(); break;
      case 'toggle-a': S.a.open[el.dataset.id] = !S.a.open[el.dataset.id]; renderResults(); break;
      case 'bounce-journey':
        S.p.by = 'journey'; S.p.q = el.dataset.q; S.p.flag = ''; S.p.status = ''; S.p.page = 1;
        S.p.open = {}; S.p.open[el.dataset.id] = true; renderTab(); break;
      case 'jflag-clear': S.j.flag = ''; S.j.page = 1; renderResults(); break;
      case 'pby': if (S.p.by === 'bounce' || el.dataset.by === 'bounce') { S.p.q = ''; S.p.flag = ''; } S.p.by = el.dataset.by; S.p.status = ''; S.p.page = 1; S.p.open = {}; S.p.sort = { k: 'sends', d: -1 }; renderTab(); break;
      case 'toggle-p': S.p.open[el.dataset.id] = !S.p.open[el.dataset.id]; renderResults(); break;
      case 'goto-journey': goto({ tab: 'journeys', q: el.dataset.q }); break;
      case 'aview': S.a.view = el.dataset.view; renderTab(); break;
      case 'agrid-open': {
        var aid = el.dataset.id;
        S.a.view = 'list'; S.a.open[aid] = true; renderTab();
        var ar = Array.prototype.filter.call(document.querySelectorAll('tr[data-act="toggle-a"]'), function (r) { return r.dataset.id === aid; })[0];
        if (ar) ar.scrollIntoView({ block: 'center' });
        break;
      }
      case 'alsev': S.al.sev = S.al.sev === el.dataset.sev ? 'all' : el.dataset.sev; renderResults(); break;
      case 'alcat': S.al.cat = el.dataset.cat; renderTab(); break;
      case 'algroup': S.al.open[el.dataset.rule] = el.getAttribute('aria-expanded') !== 'true'; renderResults(); break;
      case 'scroll-cleanup': { var cl = document.getElementById('cleanup'); if (cl) cl.scrollIntoView({ behavior: 'smooth', block: 'start' }); break; }
      case 'cleanup-go':
        if ((CLEANUP_INFO[el.dataset.key] || {}).tab === 'automations') { S.a = freshState().a; S.a.filter = 'idle'; setTab('automations'); window.scrollTo(0, 0); }
        else goto({ tab: 'journeys', q: '', flag: el.dataset.key });
        break;
      case 'goto': goto((D.alerts.filter(function (a) { return a.id === el.dataset.id; })[0] || {}).link); break;
      case 'goto-alerts': S.al = freshState().al; S.al.q = el.dataset.q; setTab('alerts'); break;
      case 'reset': {
        var keep = { j: ['size'], p: ['by', 'size'], a: ['view'], al: [] }[el.dataset.tab];
        var fresh = freshState()[el.dataset.tab];
        keep.forEach(function (k) { fresh[k] = S[el.dataset.tab][k]; });
        S[el.dataset.tab] = fresh;
        renderTab();
        break;
      }
      case 'csv-j': exportJourneysCsv(); break;
      case 'copy': copyText(el.dataset.value); break;
    }
  }

  var rerender = debounce(renderResults, 160);
  function onInput(e) {
    var el = e.target;
    if (!el.matches('[data-model]')) return;
    setModel(el.getAttribute('data-model'), el.type === 'checkbox' ? el.checked : el.value);
    if (el.getAttribute('data-model') === 'p.period') { ensurePeriodData(); renderTab(); return; }
    if (el.tagName === 'INPUT' && el.type !== 'checkbox') rerender(); else renderResults();
  }
  function onKey(e) {
    var el = e.target;
    if ((e.key === 'Enter' || e.key === ' ') && el.matches('tr[data-act]')) { e.preventDefault(); el.click(); }
  }
  function onOver(e) {
    var tip = document.getElementById('tip');
    if (!tip) return;
    var c = e.target.closest('[data-tip]');
    if (!c) { tip.style.display = 'none'; return; }
    var parts = c.getAttribute('data-tip').split('|');
    tip.innerHTML = (parts[0] ? '<strong>' + esc(parts[0]) + '</strong>' : '') + esc(parts.slice(1).join('|'));
    tip.style.display = 'block';
    var r = c.getBoundingClientRect(), w = tip.offsetWidth;
    tip.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    tip.style.top = (r.top - tip.offsetHeight - 8 < 8 ? r.bottom + 8 : r.top - tip.offsetHeight - 8) + 'px';
  }

  function copyText(text) {
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); toast(t('Copied')); } catch (err) { toast(t('Copy failed')); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(function () { toast(t('Copied')); }, fallback);
    else fallback();
  }
  function download(name, content, type) {
    var blob = new Blob([content], { type: type });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  var toastTimer;
  function toast(msg) {
    var el = document.querySelector('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.remove(); }, 1800);
  }

  // -------------------------------------------------------------------------
  // Boot
  // -------------------------------------------------------------------------
  function renderState(html) { root.innerHTML = '<div class="state"><div>' + html + '</div></div>'; }

  function start() {
    renderState('<div class="spinner"></div>' + t('Loading journeys, metrics and automation runs\u2026') +
      '<p class="muted" id="load-progress" style="font-size:12.5px;margin-top:8px"></p>');
    var names = { inventory: t('inventory'), performance: t('performance'), automations: t('automations'), days: t('daily summary') };
    function progress(tot) {
      var el = document.getElementById('load-progress');
      if (el) el.textContent = Object.keys(tot).map(function (k) { return (names[k] || k) + ': ' + fmtNum(tot[k]); }).join(' \u00b7 ');
    }
    loadAll(progress)
      .then(function (res) {
        D = buildModel(res[0], res[1], res[2], res[3], res[4]);
        var hash = (window.location.hash || '').replace('#', '');
        S.tab = TABS.indexOf(hash) >= 0 ? hash : 'journeys';
        renderShell();
      })
      .catch(function (err) {
        if (CFG.mode === 'sfmc' && (err.code === 'UNAUTHORIZED' || err.code === 'SESSION_EXPIRED')) {
          window.location.href = CFG.logoutUrl || window.location.pathname;   // the CloudPage shows the login form again
          return;
        }
        renderState('<p><strong>' + t('Could not load the data.') + '</strong></p><p class="muted">' + esc(err.message) + (err.code ? ' (' + esc(err.code) + ')' : '') +
          '</p><p><button class="btn" id="retry">' + t('Try again') + '</button></p>');
        document.getElementById('retry').addEventListener('click', start);
      });
  }

  function init() {
    root = document.getElementById('app');
    if (!root) return;
    document.documentElement.lang = PT_LANG ? 'pt-BR' : 'en';
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', function (e) { if (e.target.matches('select[data-model], input[type=checkbox][data-model]')) onInput(e); });
    root.addEventListener('keydown', onKey);
    root.addEventListener('mouseover', onOver);
    root.addEventListener('focusin', onOver);
    window.addEventListener('scroll', function () { var tip = document.getElementById('tip'); if (tip) tip.style.display = 'none'; }, { passive: true });

    if (CFG.mode === 'sfmc') { start(); return; }          // already authenticated by the CloudPage
    // ?preview=1 (used by the case-study iframe) skips the demo login without
    // remembering it, so opening the demo itself still shows the login page.
    var preview = new URLSearchParams(window.location.search).get('preview') === '1';
    if (preview || store.get(SESSION_KEY)) start(); else renderLogin();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
