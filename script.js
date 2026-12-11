define([], function () {
  'use strict';

  return function () {
    var self = this;
    var RASCUNHO = 'ting_rascunho_v6';
    var CICLO_PINTURA = 10000;
    var CACHE_MS = 90000;
    var CONCURRENCY = 3;
    var RETRIES = 3;
    var timerPintura = null;
    var msgTimer = null;
    var refreshTimer = null;
    var pipelines = [];
    var pipelinesOk = false;
    var eventosLigados = false;
    var observer = null;

    var cacheDados = {};
    var cacheEm = 0;
    var buscando = false;

    var config = {
      corCliente: { ativo: true, cor: '#ED3535', funis: [] },
      corOperador: { ativo: false, cor: '#9FE1CB', funis: [] },
      reguas: [],
      ts: 0
    };

    function sleep(ms) {
      return new Promise(function (resolve) { setTimeout(resolve, ms); });
    }

    function ajax(url, opts) {
      opts = opts || {};
      opts.headers = opts.headers || {};
      opts.headers['X-Requested-With'] = 'XMLHttpRequest';
      opts.credentials = 'same-origin';
      return fetch(url, opts);
    }

    function ajaxComRetry(url, opts, tentativas) {
      tentativas = typeof tentativas === 'number' ? tentativas : RETRIES;
      return ajax(url, opts).then(function (r) {
        if ((r.status === 429 || r.status >= 500) && tentativas > 1) {
          var espera = (RETRIES - tentativas + 1) * 400;
          return sleep(espera).then(function () {
            return ajaxComRetry(url, opts, tentativas - 1);
          });
        }
        return r;
      }).catch(function () {
        if (tentativas > 1) {
          return sleep(400).then(function () {
            return ajaxComRetry(url, opts, tentativas - 1);
          });
        }
        return { ok: false, status: 0, json: function () { return Promise.resolve({}); } };
      });
    }

    function mapLimit(items, limit, fn) {
      return new Promise(function (resolve) {
        var out = new Array(items.length);
        var idx = 0;
        var ativos = 0;
        var feito = 0;

        function kick() {
          while (ativos < limit && idx < items.length) {
            (function (i) {
              ativos += 1;
              Promise.resolve(fn(items[i], i))
                .then(function (v) { out[i] = v; })
                .catch(function () { out[i] = []; })
                .then(function () {
                  ativos -= 1;
                  feito += 1;
                  if (feito >= items.length) { resolve(out); }
                  else { kick(); }
                });
            })(idx);
            idx += 1;
          }
          if (items.length === 0) { resolve(out); }
        }

        kick();
      });
    }

    function codigo() {
      try {
        return self.get_settings().widget_code;
      } catch (e) {
        return '';
      }
    }

    function widgetId() {
      try {
        var s = self.get_settings() || {};
        return s.id || s.widget_id || '';
      } catch (e) {
        return '';
      }
    }

    function normalizar(c) {
      if (!c || typeof c !== 'object') { return null; }
      if (!c.corCliente) { c.corCliente = { ativo: false, cor: '#ED3535', funis: [] }; }
      if (!c.corOperador) { c.corOperador = { ativo: false, cor: '#9FE1CB', funis: [] }; }
      if (!c.corCliente.funis) { c.corCliente.funis = []; }
      if (!c.corOperador.funis) { c.corOperador.funis = []; }
      if (!c.reguas) { c.reguas = []; }
      if (!c.ts) { c.ts = 0; }
      delete c.ativo;
      delete c.horario;
      if (c.corOperador) { delete c.corOperador.selo; }
      return c;
    }

    function lerDaConta() {
      try {
        var s = self.get_settings();
        var bruto = s ? s.custom : null;
        if (!bruto) { return null; }
        if (typeof bruto === 'string') { bruto = JSON.parse(bruto); }
        return normalizar(bruto);
      } catch (e) {
        return null;
      }
    }

    function lerRascunho() {
      try {
        var raw = localStorage.getItem(RASCUNHO);
        return raw ? normalizar(JSON.parse(raw)) : null;
      } catch (e) {
        return null;
      }
    }

    function limparRascunho() {
      try { localStorage.removeItem(RASCUNHO); } catch (e) {}
    }

    function carregarConfig() {
      var conta = lerDaConta();
      var rasc = lerRascunho();

      if (conta && rasc) {
        if (rasc.ts > conta.ts) {
          config = rasc;
          return 'rascunho';
        }
        config = conta;
        limparRascunho();
        return 'conta';
      }
      if (conta) {
        config = conta;
        return 'conta';
      }
      if (rasc) {
        config = rasc;
        return 'rascunho';
      }
      return 'padrao';
    }

    function gravarNoInput(cfg) {
      var input = document.getElementById(codigo() + '_custom');
      if (!input) { return false; }
      input.value = JSON.stringify(cfg);
      try {
        var ev = document.createEvent('HTMLEvents');
        ev.initEvent('change', true, true);
        input.dispatchEvent(ev);
      } catch (e) {
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      return true;
    }

    // Save único: tenta gravar na conta via API + set_settings
    function salvarNaConta() {
      config.ts = Date.now();
      var payload = JSON.stringify(config);

      try {
        if (typeof self.set_settings === 'function') {
          self.set_settings({ custom: payload });
        }
      } catch (e) {}

      gravarNoInput(config);

      try {
        localStorage.setItem(RASCUNHO, payload);
      } catch (e) {}

      var body = [];
      body.push('action=' + encodeURIComponent('edit'));
      body.push('code=' + encodeURIComponent(codigo()));
      body.push('widget_active=' + encodeURIComponent('Y'));
      body.push('settings%5Bcustom%5D=' + encodeURIComponent(payload));
      var id = widgetId();
      if (id) { body.push('id=' + encodeURIComponent(id)); }

      return ajaxComRetry('/ajax/widgets/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.join('&')
      }).then(function (r) {
        if (!r || !r.ok) {
          return { ok: false, modo: 'rascunho' };
        }
        limparRascunho();
        return { ok: true, modo: 'conta' };
      }).catch(function () {
        return { ok: false, modo: 'rascunho' };
      });
    }

    function carregarPipelines() {
      return ajaxComRetry('/ajax/v4/leads/pipelines')
        .then(function (r) { return r.json ? r.json() : {}; })
        .then(function (j) {
          pipelines = (j._embedded && j._embedded.pipelines) || [];
          pipelinesOk = true;
          return pipelines;
        })
        .catch(function () {
          pipelinesOk = pipelines.length > 0;
          return pipelines;
        });
    }

    function segundos(valor, unidade) {
      var n = parseInt(valor, 10) || 0;
      if (unidade === 'h') { return n * 3600; }
      if (unidade === 'dia') { return n * 86400; }
      return n * 60;
    }

    function funilDaEtapa(statusId) {
      for (var i = 0; i < pipelines.length; i++) {
        var sts = (pipelines[i]._embedded && pipelines[i]._embedded.statuses) || [];
        for (var j = 0; j < sts.length; j++) {
          if (String(sts[j].id) === String(statusId)) {
            return String(pipelines[i].id);
          }
        }
      }
      return null;
    }

    function funilPermitido(lista, funilId) {
      if (!lista || !lista.length) { return true; }
      return funilId && lista.indexOf(String(funilId)) !== -1;
    }

    function acharAreaAvancada() {
      var code = codigo();
      var candidatos = [
        code ? document.getElementById('work-area-' + code) : null,
        document.querySelector('[id^="work-area-"]'),
        document.querySelector('.work-area'),
        document.getElementById('work_area'),
        document.querySelector('.widget_settings_block'),
        document.querySelector('.list__body'),
        document.querySelector('#page_holder .card-widgets__elements'),
        document.querySelector('.content__account__settings')
      ];
      for (var i = 0; i < candidatos.length; i++) {
        if (candidatos[i]) { return candidatos[i]; }
      }
      return null;
    }

    function corDoLead(info, statusId) {
      if (!info) { return null; }
      if (info.status !== 0) { return null; }

      var agora = Math.floor(Date.now() / 1000);
      var decorrido = agora - info.ultimaMsg;
      var quem = info.autorTipo === 'contact' ? 'cliente' : 'operador';
      var funilId = funilDaEtapa(statusId);
      var cor = null;

      if (quem === 'cliente' && config.corCliente.ativo) {
        if (funilPermitido(config.corCliente.funis, funilId)) {
          cor = config.corCliente.cor;
        }
      }
      if (quem === 'operador' && config.corOperador.ativo) {
        if (funilPermitido(config.corOperador.funis, funilId)) {
          cor = config.corOperador.cor;
        }
      }

      var maiorTempo = -1;
      config.reguas.forEach(function (r) {
        if (r.destinatario !== quem) { return; }
        if ((r.etapas || []).indexOf(String(statusId)) === -1) { return; }
        var limite = segundos(r.valor, r.unidade);
        if (decorrido >= limite && limite > maiorTempo) {
          maiorTempo = limite;
          cor = r.cor;
        }
      });

      return cor;
    }

    function coletarCards() {
      var els = document.querySelectorAll('.pipeline_leads__item');
      var lista = [];
      for (var i = 0; i < els.length; i++) {
        var id = els[i].getAttribute('data-id');
        if (!id) { continue; }
        var rect = els[i].getBoundingClientRect();
        if (rect.bottom < -80 || rect.top > (window.innerHeight + 80)) { continue; }
        lista.push({ el: els[i], leadId: id });
      }
      return lista;
    }

    function etapaDoCard(el) {
      var col = el.closest('.pipeline_items__list');
      if (!col) { return null; }
      var sid = col.getAttribute('data-id');
      if (!sid && col.id) {
        sid = col.id.replace('pipeline_items__list_', '');
      }
      return sid;
    }

    function buscarChats(leadId) {
      return ajaxComRetry('/ajax/v4/leads/' + leadId + '/chats')
        .then(function (r) { return r.json ? r.json() : {}; })
        .then(function (j) {
          var chats = (j._embedded && j._embedded.chats) || [];
          return chats.map(function (c) { return c.chat_id; });
        })
        .catch(function () { return []; });
    }

    function buscarTalks(chatIds) {
      if (chatIds.length === 0) { return Promise.resolve({}); }
      var body = chatIds.map(function (id) {
        return 'chats_ids[]=' + encodeURIComponent(id);
      }).join('&');

      return ajaxComRetry('/ajax/v2/talks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body
      })
        .then(function (r) { return r.json ? r.json() : {}; })
        .catch(function () { return {}; });
    }

    function mesclarPorLead(resp) {
      Object.keys(resp || {}).forEach(function (chatId) {
        var convs = resp[chatId] || [];
        convs.forEach(function (c) {
          var leadId = String(c.entity_id);
          var atual = cacheDados[leadId];
          if (!atual || c.last_message_date > atual.ultimaMsg) {
            cacheDados[leadId] = {
              ultimaMsg: c.last_message_date,
              autorTipo: c.last_message_author ? c.last_message_author.type : null,
              status: c.status
            };
          }
        });
      });
      cacheEm = Date.now();
    }

    function buscarDados(leadIds, forcar) {
      if (!leadIds.length) { return Promise.resolve(cacheDados); }
      if (buscando && !forcar) { return Promise.resolve(cacheDados); }
      buscando = true;

      return mapLimit(leadIds, CONCURRENCY, function (id) {
        return buscarChats(id);
      }).then(function (listas) {
        var todos = [];
        var vistos = {};
        listas.forEach(function (l) {
          (l || []).forEach(function (id) {
            if (!vistos[id]) {
              vistos[id] = true;
              todos.push(id);
            }
          });
        });
        return buscarTalks(todos);
      }).then(function (resp) {
        mesclarPorLead(resp);
        buscando = false;
        return cacheDados;
      }).catch(function () {
        buscando = false;
        return cacheDados;
      });
    }

    function aplicarCores(cards) {
      cards.forEach(function (c) {
        var cor = corDoLead(cacheDados[c.leadId], etapaDoCard(c.el));
        c.el.style.backgroundColor = cor || '';
      });
    }

    function cacheExpirado() {
      return !cacheEm || (Date.now() - cacheEm) > CACHE_MS;
    }

    function idsSemCache(cards) {
      var out = [];
      cards.forEach(function (c) {
        if (!cacheDados[c.leadId]) { out.push(c.leadId); }
      });
      return out;
    }

    function processar(forcarFetch) {
      if (location.pathname.indexOf('/leads/') === -1) { return; }
      var cards = coletarCards();
      if (cards.length === 0) { return; }

      if (!pipelinesOk) {
        carregarPipelines().then(function () { processar(forcarFetch); });
        return;
      }

      // Sempre reaplica cor do cache (réguas avançam com o tempo)
      aplicarCores(cards);

      var faltando = idsSemCache(cards);
      var precisaFetch = forcarFetch || cacheExpirado() || faltando.length > 0;
      if (!precisaFetch) { return; }

      var ids = forcarFetch || cacheExpirado()
        ? cards.map(function (c) { return c.leadId; })
        : faltando;

      buscarDados(ids, !!forcarFetch).then(function () {
        aplicarCores(coletarCards());
      });
    }

    function forcarRefresh() {
      processar(true);
    }

    function agendarRefresh() {
      if (refreshTimer) { clearTimeout(refreshTimer); }
      refreshTimer = setTimeout(function () {
        refreshTimer = null;
        forcarRefresh();
      }, 350);
    }

    function ligarEventos() {
      if (eventosLigados) { return; }
      eventosLigados = true;

      document.addEventListener('visibilitychange', function () {
        if (!document.hidden) { agendarRefresh(); }
      });

      window.addEventListener('focus', agendarRefresh);

      document.addEventListener('scroll', function () {
        processar(false);
      }, true);

      try {
        observer = new MutationObserver(function () {
          processar(false);
        });
        var root = document.querySelector('.pipeline_wrapper, .list__body, #list_page_holder, body');
        if (root) {
          observer.observe(root, { childList: true, subtree: true });
        }
      } catch (e) {}

      // Eventos internos do Kommo/amoCRM, quando existirem
      try {
        if (window.APP && APP.router && typeof APP.router.on === 'function') {
          APP.router.on('cloned', agendarRefresh);
        }
      } catch (e) {}

      try {
        if (window.$) {
          $(document).on(
            'page:changed page:load lead:changed talk:change message:added',
            agendarRefresh
          );
        }
      } catch (e) {}
    }

    function desligarEventos() {
      if (observer) {
        try { observer.disconnect(); } catch (e) {}
        observer = null;
      }
      eventosLigados = false;
    }

    function ligar() {
      if (timerPintura) { clearInterval(timerPintura); }
      ligarEventos();
      processar(true);
      // Ciclo leve: só repinta do cache; fetch só se expirou / falta lead
      timerPintura = setInterval(function () { processar(false); }, CICLO_PINTURA);
    }

    function urlAvancada() {
      return '/settings/widgets/' + codigo() + '/';
    }

    function montarBotaoCustom() {
      var alvo = document.getElementById(codigo() + '_custom_content');
      if (!alvo) { return false; }

      carregarConfig();
      gravarNoInput(config);

      if (alvo.querySelector('#ting_link_cfg')) { return true; }

      var wrap = document.createElement('div');

      var a = document.createElement('a');
      a.id = 'ting_link_cfg';
      a.href = urlAvancada();
      a.textContent = 'Abrir configurações do tingimento';
      a.style.cssText = 'display:inline-block;margin-top:10px;padding:9px 20px;' +
        'background:#2f8de4;color:#fff;border-radius:6px;font-size:14px;text-decoration:none;';

      var aviso = document.createElement('div');
      aviso.style.cssText = 'margin-top:10px;font-size:12px;color:#888;';
      aviso.textContent = 'Configure e clique em Guardar — salva direto na conta.';

      wrap.appendChild(a);
      wrap.appendChild(aviso);
      alvo.appendChild(wrap);

      var campo = alvo.closest('.widget_settings_block__item_field');
      if (campo) { campo.style.display = ''; }

      return true;
    }

    function cssConfig() {
      return [
        '.ting-cfg{padding:20px;max-width:1100px;color:#1f2328!important;font-family:inherit;box-sizing:border-box;}',
        '.ting-cfg *{box-sizing:border-box;}',
        '.ting-cfg .ting-aviso{margin:0 0 16px;padding:10px 14px;background:#fff6e0;border:1px solid #f0d9a0;border-radius:6px;font-size:13px;color:#5c4a1a!important;}',
        '.ting-cfg .ting-bloco{margin:0 0 22px;padding:16px;background:#f0f2f5;border-radius:8px;color:#1f2328!important;}',
        '.ting-cfg .ting-mb14{margin-bottom:20px;}',
        '.ting-cfg .ting-linha{display:block;margin:0 0 8px;font-size:14px;color:#1f2328!important;line-height:1.5;}',
        '.ting-cfg .ting-hint{display:block;margin:8px 0 10px;font-size:12px;color:#5c6570!important;}',
        '.ting-cfg .ting-funis{display:block;margin:0;padding:0;}',
        '.ting-cfg .ting-chip{display:inline-block!important;margin:0 10px 10px 0!important;padding:6px 10px!important;font-size:13px!important;line-height:1.3!important;color:#1f2328!important;background:#fff!important;border:1px solid #cfd6dd!important;border-radius:6px!important;vertical-align:top;white-space:nowrap;}',
        '.ting-cfg .ting-chip input{margin:0 6px 0 0!important;vertical-align:middle;}',
        '.ting-cfg .ting-titulo{display:inline-block;margin:0 0 12px;padding:4px 10px;font-size:15px;color:#1f2328!important;background:#f0f2f5;border-radius:6px;}',
        '.ting-cfg .ting-regua{display:block;margin:0 0 12px;padding:12px;background:#fff;border:1px solid #cfd6dd;border-radius:8px;color:#1f2328!important;}',
        '.ting-cfg .ting-regua input,.ting-cfg .ting-regua select{margin:0 8px 8px 0;padding:6px 8px;color:#1f2328;background:#fff;border:1px solid #cfd6dd;border-radius:4px;}',
        '.ting-cfg .ting-regua input.ting_nome{width:140px;}',
        '.ting-cfg .ting-regua input.ting_valor{width:70px;}',
        '.ting-cfg .ting-etapas{display:block;margin-top:4px;}',
        '.ting-cfg .ting-etapas label{display:inline-block!important;margin:0 10px 8px 0!important;padding:4px 8px!important;font-size:13px!important;color:#1f2328!important;background:#f7f8fa!important;border:1px solid #e2e6ea!important;border-radius:4px!important;}',
        '.ting-cfg .ting-btn-sec{display:inline-block;margin:10px 0 0;padding:8px 14px;background:#fff;border:1px solid #cfd6dd;border-radius:6px;cursor:pointer;color:#1f2328!important;font-size:14px;}',
        '.ting-cfg .ting-btn-pri{display:inline-block;padding:9px 22px;background:#2f8de4;color:#fff!important;border:none;border-radius:6px;font-size:14px;cursor:pointer;}',
        '.ting-cfg .ting-btn-del{padding:4px 10px;border:1px solid #cfd6dd;background:#fff;border-radius:5px;cursor:pointer;color:#1f2328!important;}',
        '.ting-cfg .ting-acoes{margin-top:24px;}',
        '.ting-cfg #ting_msg{margin-left:12px;font-size:13px;opacity:0;transition:opacity .3s;color:#1f2328!important;}'
      ].join('');
    }

    function garantirCss() {
      var id = 'ting-cfg-style';
      var el = document.getElementById(id);
      if (!el) {
        el = document.createElement('style');
        el.id = id;
        document.head.appendChild(el);
      }
      el.textContent = cssConfig();
    }

    function htmlFunis(prefixo, marcados) {
      var h = '';
      if (!pipelines.length) {
        return '<span class="ting-hint">Nenhum funil carregado</span>';
      }
      h += '<div class="ting-hint">Vazio = todos os funis</div>';
      h += '<div class="ting-funis">';
      pipelines.forEach(function (p) {
        var chk = marcados.indexOf(String(p.id)) !== -1 ? ' checked' : '';
        h += '<label class="ting-chip">';
        h += '<input type="checkbox" class="' + prefixo + '" value="' + p.id + '"' + chk + '>';
        h += p.name;
        h += '</label>';
      });
      h += '</div>';
      return h;
    }

    function htmlConfig(origem) {
      var h = '';
      h += '<div class="ting-cfg">';
      h += '<style>' + cssConfig() + '</style>';

      if (origem === 'rascunho') {
        h += '<div class="ting-aviso">';
        h += 'Há alterações locais. Clique em <strong>Guardar</strong> para gravar na conta.';
        h += '</div>';
      }

      h += '<div class="ting-bloco">';

      h += '<div class="ting-mb14">';
      h += '<label class="ting-linha">';
      h += '<input type="checkbox" id="ting_cli_on"' + (config.corCliente.ativo ? ' checked' : '') + '> ';
      h += 'Pintar quando a última mensagem for do cliente ';
      h += '<input type="color" id="ting_cli_cor" value="' + config.corCliente.cor + '">';
      h += '</label>';
      h += '<div id="ting_cli_funis"></div>';
      h += '</div>';

      h += '<div>';
      h += '<label class="ting-linha">';
      h += '<input type="checkbox" id="ting_ope_on"' + (config.corOperador.ativo ? ' checked' : '') + '> ';
      h += 'Pintar quando a última mensagem for do operador ';
      h += '<input type="color" id="ting_ope_cor" value="' + config.corOperador.cor + '">';
      h += '</label>';
      h += '<div id="ting_ope_funis"></div>';
      h += '</div>';

      h += '</div>';

      h += '<h3 class="ting-titulo">Réguas de tempo</h3>';
      h += '<div id="ting_reguas"></div>';
      h += '<button type="button" id="ting_add" class="ting-btn-sec">+ Adicionar régua</button>';

      h += '<div class="ting-acoes">';
      h += '<button type="button" id="ting_save" class="ting-btn-pri">Guardar</button>';
      h += '<span id="ting_msg"></span>';
      h += '</div>';

      h += '</div>';
      return h;
    }

    function htmlRegua(r, idx) {
      var h = '<div class="ting_regua ting-regua" data-idx="' + idx + '">';

      h += '<input type="text" class="ting_nome" placeholder="Nome (opcional)" value="' +
        (r.nome || '').replace(/"/g, '&quot;') + '">';

      h += '<select class="ting_funil">';
      h += '<option value="">Escolha o funil</option>';
      pipelines.forEach(function (p) {
        var sel = String(r.funil) === String(p.id) ? ' selected' : '';
        h += '<option value="' + p.id + '"' + sel + '>' + p.name + '</option>';
      });
      h += '</select>';

      h += '<select class="ting_dest">';
      h += '<option value="cliente"' + (r.destinatario === 'cliente' ? ' selected' : '') + '>Cliente</option>';
      h += '<option value="operador"' + (r.destinatario === 'operador' ? ' selected' : '') + '>Operador</option>';
      h += '</select>';

      h += '<input type="color" class="ting_cor" value="' + (r.cor || '#ED3535') + '">';
      h += '<input type="number" class="ting_valor" value="' + (r.valor || 30) + '">';

      h += '<select class="ting_unidade">';
      ['min', 'h', 'dia'].forEach(function (u) {
        h += '<option value="' + u + '"' + (r.unidade === u ? ' selected' : '') + '>' + u + '</option>';
      });
      h += '</select>';

      h += '<button type="button" class="ting_del ting-btn-del">remover</button>';

      h += '<div class="ting_etapas ting-etapas"></div>';
      h += '</div>';
      return h;
    }

    function renderEtapas(div, funilId, marcadas) {
      div.innerHTML = '';
      if (!funilId) { return; }
      var p = pipelines.filter(function (x) { return String(x.id) === String(funilId); })[0];
      if (!p || !p._embedded) { return; }
      var sts = p._embedded.statuses || [];
      sts.forEach(function (s) {
        var chk = (marcadas || []).indexOf(String(s.id)) !== -1 ? ' checked' : '';
        var lbl = document.createElement('label');
        lbl.className = 'ting-chip';
        lbl.innerHTML = '<input type="checkbox" class="ting_et" value="' + s.id + '"' + chk + '>' + s.name;
        div.appendChild(lbl);
      });
    }

    function montarReguas() {
      var box = document.getElementById('ting_reguas');
      if (!box) { return; }
      box.innerHTML = '';
      config.reguas.forEach(function (r, i) {
        box.insertAdjacentHTML('beforeend', htmlRegua(r, i));
      });
      var divs = box.querySelectorAll('.ting_regua');
      for (var i = 0; i < divs.length; i++) {
        (function (d, idx) {
          var sel = d.querySelector('.ting_funil');
          var et = d.querySelector('.ting_etapas');
          renderEtapas(et, sel.value, config.reguas[idx].etapas || []);
          sel.addEventListener('change', function () {
            renderEtapas(et, sel.value, []);
          });
          d.querySelector('.ting_del').addEventListener('click', function () {
            lerTela();
            config.reguas.splice(idx, 1);
            montarReguas();
          });
        })(divs[i], i);
      }
    }

    function lerCheckboxes(classe) {
      var out = [];
      var els = document.querySelectorAll('.' + classe);
      for (var i = 0; i < els.length; i++) {
        if (els[i].checked) { out.push(els[i].value); }
      }
      return out;
    }

    function lerTela() {
      config.corCliente.ativo = document.getElementById('ting_cli_on').checked;
      config.corCliente.cor = document.getElementById('ting_cli_cor').value;
      config.corCliente.funis = lerCheckboxes('ting_cli_f');

      config.corOperador.ativo = document.getElementById('ting_ope_on').checked;
      config.corOperador.cor = document.getElementById('ting_ope_cor').value;
      config.corOperador.funis = lerCheckboxes('ting_ope_f');

      var novas = [];
      var divs = document.querySelectorAll('.ting_regua');
      for (var i = 0; i < divs.length; i++) {
        var d = divs[i];
        var etapas = [];
        var chks = d.querySelectorAll('.ting_et');
        for (var j = 0; j < chks.length; j++) {
          if (chks[j].checked) { etapas.push(chks[j].value); }
        }
        var nomeEl = d.querySelector('.ting_nome');
        novas.push({
          nome: nomeEl ? nomeEl.value : '',
          funil: d.querySelector('.ting_funil').value,
          destinatario: d.querySelector('.ting_dest').value,
          cor: d.querySelector('.ting_cor').value,
          valor: d.querySelector('.ting_valor').value,
          unidade: d.querySelector('.ting_unidade').value,
          etapas: etapas
        });
      }
      config.reguas = novas;
    }

    function mostrarMsg(texto, ok) {
      var el = document.getElementById('ting_msg');
      if (!el) { return; }
      el.textContent = texto;
      el.style.color = ok ? '#4a9d5f' : '#d14343';
      el.style.opacity = '1';
      if (msgTimer) { clearTimeout(msgTimer); }
      msgTimer = setTimeout(function () {
        el.style.opacity = '0';
      }, 4000);
    }

    function ligarUiAvancada() {
      montarReguas();

      var add = document.getElementById('ting_add');
      if (add) {
        add.addEventListener('click', function () {
          lerTela();
          config.reguas.push({
            nome: '',
            funil: '',
            destinatario: 'cliente',
            cor: '#ED3535',
            valor: 30,
            unidade: 'min',
            etapas: []
          });
          montarReguas();
        });
      }

      var btn = document.getElementById('ting_save');
      if (!btn) { return; }

      btn.addEventListener('mousedown', function () {
        btn.style.transform = 'scale(0.96)';
        btn.style.background = '#2678c4';
      });
      btn.addEventListener('mouseup', function () {
        btn.style.transform = 'scale(1)';
        btn.style.background = '#2f8de4';
      });
      btn.addEventListener('mouseleave', function () {
        btn.style.transform = 'scale(1)';
        btn.style.background = '#2f8de4';
      });

      btn.addEventListener('click', function () {
        lerTela();
        btn.disabled = true;
        mostrarMsg('Salvando…', true);
        salvarNaConta().then(function (res) {
          btn.disabled = false;
          if (res.ok) {
            mostrarMsg('Salvo na conta', true);
          } else {
            mostrarMsg('Guardado localmente — tente Guardar de novo', false);
          }
        });
      });
    }

    this.callbacks = {
      render: function () {
        carregarConfig();
        ligar();
        return true;
      },

      init: function () {
        carregarConfig();
        return true;
      },

      bind_actions: function () { return true; },

      settings: function () {
        montarBotaoCustom();
        setTimeout(montarBotaoCustom, 300);
        return true;
      },

      onSave: function () {
        carregarConfig();
        gravarNoInput(config);
        return true;
      },

      advancedSettings: function () {
        var origem = carregarConfig();
        var area = acharAreaAvancada();
        if (!area) {
          setTimeout(function () {
            if (acharAreaAvancada() && !document.getElementById('ting_save')) {
              self.callbacks.advancedSettings();
            }
          }, 400);
          return true;
        }

        garantirCss();
        area.innerHTML = htmlConfig(origem);

        carregarPipelines().then(function () {
          var cli = document.getElementById('ting_cli_funis');
          var ope = document.getElementById('ting_ope_funis');
          if (cli) {
            cli.innerHTML = htmlFunis('ting_cli_f', config.corCliente.funis || []);
          }
          if (ope) {
            ope.innerHTML = htmlFunis('ting_ope_f', config.corOperador.funis || []);
          }
          ligarUiAvancada();
        }).catch(function () {
          mostrarMsg('Erro ao carregar funis', false);
        });

        return true;
      },

      destroy: function () {
        if (timerPintura) { clearInterval(timerPintura); }
        if (refreshTimer) { clearTimeout(refreshTimer); }
        desligarEventos();
      }
    };

    return this;
  };
});
