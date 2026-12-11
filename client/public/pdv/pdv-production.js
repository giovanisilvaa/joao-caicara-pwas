/* Núcleo de produção do PDV — envio único, separação cozinha/bar e impressão pela mesma impressora. */
(() => {
  window.PDV_PRODUCTION_RUNTIME = 'v40';
  const clone = valor => valor == null ? valor : JSON.parse(JSON.stringify(valor));
  const escapar = valor => String(valor ?? '').replace(/[&<>"']/g, caractere => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[caractere]));
  const SEQUENCIA_ESPECIAL_ID = 300;
  const RODIZIO_ID = 9301;

  const normalizarTexto = valor => String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

  function ehSequenciaEspecial(item) {
    return Number(item?.id) === SEQUENCIA_ESPECIAL_ID || normalizarTexto(item?.nome) === 'sequencia especial caicara';
  }

  function ehRodizio(item) {
    const idOriginal = Number(item?.produtoOriginalId ?? item?.id);
    const nomeOriginal = normalizarTexto(item?.nomeOriginal || item?.nome);
    return idOriginal === RODIZIO_ID || nomeOriginal === 'rodizio';
  }

  function agruparPorVia(itens) {
    const grupos = new Map();
    (itens || []).forEach(item => {
      const titulo = String(item?.tituloProducao || '').trim();
      const chave = titulo || '__padrao__';
      if (!grupos.has(chave)) grupos.set(chave, { titulo, itens: [] });
      grupos.get(chave).itens.push(item);
    });
    return [...grupos.values()];
  }

  function quantidadeSequencias(itens) {
    return (itens || []).reduce((total, item) => {
      if (!ehSequenciaEspecial(item)) return total;
      return total + Math.max(0, Number(item?.qtd ?? 1) || 0);
    }, 0);
  }

  function criarDocumentosSequenciaEspecial(doc) {
    if (!doc || doc.reimprimirTudo) return doc ? [doc] : [];
    const itens = Array.isArray(doc.itens) ? doc.itens : [];
    const quantidade = quantidadeSequencias(itens);
    if (!quantidade) return [doc];

    const demaisItens = itens.filter(item => !ehSequenciaEspecial(item));
    const base = {
      numeroMesa: doc.numeroMesa ?? doc.mesa,
      cliente: doc.cliente || '',
      criadoEm: doc.criadoEm || Date.now()
    };
    const documentos = [];

    if (demaisItens.length) documentos.push({ ...doc, itens: clone(demaisItens) });

    documentos.push({
      ...base,
      setor: 'cozinha',
      titulo: 'PEDIDO SUSHI',
      viaEspecial: 'sequencia_especial_sushi',
      itens: [{ qtd: quantidade, nome: 'Sequência Especial Caiçara' }]
    });
    documentos.push({
      ...base,
      setor: 'cozinha',
      titulo: 'PEDIDO COZINHA',
      viaEspecial: 'sequencia_especial_entradas_quentes',
      itens: [{ qtd: quantidade, nome: 'ENTRADAS QUENTES' }]
    });

    return documentos;
  }

  function criarViaRodizioSushi(doc) {
    if (!doc || doc.reimprimirTudo || doc.viaEspecial === 'rodizio_sushi') return [];
    const itensRodizio = (Array.isArray(doc.itens) ? doc.itens : []).filter(ehRodizio);
    if (!itensRodizio.length) return [];
    return [{
      numeroMesa: doc.numeroMesa ?? doc.mesa,
      cliente: doc.cliente || '',
      criadoEm: doc.criadoEm || Date.now(),
      setor: 'cozinha',
      titulo: 'PEDIDO SUSHI',
      viaEspecial: 'rodizio_sushi',
      itens: clone(itensRodizio)
    }];
  }

  function expandirDocumentosEspeciais(documentos) {
    const expandidos = [];
    (documentos || []).forEach(doc => {
      const documentosSequencia = criarDocumentosSequenciaEspecial(doc);
      documentosSequencia.forEach(documento => {
        expandidos.push(documento);
        expandidos.push(...criarViaRodizioSushi(documento));
      });
    });
    return expandidos;
  }

  function htmlItens(itens) {
    return (itens || []).map(item => {
      const obs = item.obs ? `<div style="font-size:13px;font-weight:normal;margin:2px 0 0 0;">↳ Obs: ${escapar(item.obs)}</div>` : '';
      const serve2 = item.servePara2 ? `<div style="font-size:11px;font-weight:normal;margin:2px 0 0 0;">(serve bem 2 pessoas)</div>` : '';
      return `<div class="cozinha-item">[ ] ${Number(item.qtd) || 0}x ${escapar(item.nome)}${obs}${serve2}</div>`;
    }).join('');
  }

  function prepararImpressao(setor, numeroMesa, cliente, itens, reimprimirTudo = false, criadoEm = Date.now(), tituloPersonalizado = '') {
    document.getElementById('prod-titulo').innerText = tituloPersonalizado || `${setor === 'bar' ? 'PEDIDO BAR' : 'PEDIDO COZINHA'}${reimprimirTudo ? ' (REIMPRESSÃO)' : ''}`;
    document.getElementById('prod-mesa').innerText = numeroMesa;
    document.getElementById('prod-cliente').innerText = cliente || 'Balcão/Geral';
    document.getElementById('prod-data').innerText = new Date(criadoEm || Date.now()).toLocaleString('pt-BR');
    document.getElementById('prod-itens').innerHTML = htmlItens(itens);
  }

  function aguardarImpressaoNavegador() {
    return new Promise((resolve, reject) => {
      let iniciou = false;
      let timer;
      const limpar = () => {
        clearTimeout(timer);
        window.removeEventListener('beforeprint', antes);
        window.removeEventListener('afterprint', depois);
      };
      const falhar = () => {
        limpar();
        const erro = new Error(iniciou
          ? 'O navegador iniciou a impressão, mas não confirmou o término. Confira a impressora antes de reimprimir.'
          : 'O navegador não iniciou a impressão automática. Confira os pedidos no painel de produção.');
        erro.codigo = iniciou ? 'impressao_sem_conclusao' : 'impressao_bloqueada';
        reject(erro);
      };
      const antes = () => {
        iniciou = true;
        clearTimeout(timer);
        timer = setTimeout(falhar, 90000);
      };
      const depois = () => {
        limpar();
        if (iniciou) resolve();
        else reject(new Error('O navegador encerrou a impressão sem iniciar o cupom.'));
      };
      window.addEventListener('beforeprint', antes);
      window.addEventListener('afterprint', depois);
      timer = setTimeout(falhar, 5000);
      try { window.print(); }
      catch (erro) { limpar(); reject(erro); }
    });
  }

  function imprimirAgora(confirmarCiclo = false) {
    document.body.classList.add('print-mode-producao');
    if (confirmarCiclo) {
      return aguardarImpressaoNavegador().finally(() => document.body.classList.remove('print-mode-producao'));
    }
    try {
      window.print();
    } finally {
      document.body.classList.remove('print-mode-producao');
    }
  }

  function garantirEstruturaLote() {
    let estilo = document.getElementById('pdv-print-lote-style');
    if (!estilo) {
      estilo = document.createElement('style');
      estilo.id = 'pdv-print-lote-style';
      estilo.textContent = `
        #cupom-producao-lote { display:none; }
        @media print {
          body.print-mode-producao-lote #cupom-producao { display:none !important; }
          body.print-mode-producao-lote #cupom-producao-lote { display:block !important; width:80mm !important; padding:0 !important; margin:0 auto !important; }
          body.print-mode-producao-lote #cupom-producao-lote .pdv-comanda-folha { display:block !important; width:80mm; padding:4mm; margin:0; box-sizing:border-box; }
          body.print-mode-producao-lote #cupom-producao-lote .pdv-comanda-folha:not(:last-child) { page-break-after:always; break-after:page; }
          body.print-mode-producao-lote #cupom-producao-lote .pdv-comanda-folha:last-child { page-break-after:auto; break-after:auto; }
        }
      `;
      document.head.appendChild(estilo);
    }

    let container = document.getElementById('cupom-producao-lote');
    if (!container) {
      container = document.createElement('div');
      container.id = 'cupom-producao-lote';
      container.className = 'print-container';
      document.body.appendChild(container);
    }
    return container;
  }

  function imprimirLote(documentos, confirmarCiclo = false) {
    const base = (documentos || []).filter(doc => doc && Array.isArray(doc.itens) && doc.itens.length);
    const lista = expandirDocumentosEspeciais(base);
    if (!lista.length) return;
    if (lista.length === 1) {
      const doc = lista[0];
      prepararImpressao(doc.setor, doc.numeroMesa ?? doc.mesa, doc.cliente, doc.itens, Boolean(doc.reimprimirTudo), doc.criadoEm, doc.titulo || '');
      return imprimirAgora(confirmarCiclo);
    }

    const container = garantirEstruturaLote();
    container.innerHTML = lista.map(doc => {
      const setor = doc.setor === 'bar' ? 'bar' : 'cozinha';
      const titulo = doc.titulo || `${setor === 'bar' ? 'PEDIDO BAR' : 'PEDIDO COZINHA'}${doc.reimprimirTudo ? ' (REIMPRESSÃO)' : ''}`;
      const mesa = doc.numeroMesa ?? doc.mesa ?? '-';
      const cliente = doc.cliente || 'Balcão/Geral';
      const data = new Date(doc.criadoEm || Date.now()).toLocaleString('pt-BR');
      return `<section class="pdv-comanda-folha">
        <div class="t-header">
          <h2>${escapar(titulo)}</h2>
          <p style="font-size:16px;">MESA: <strong>${escapar(mesa)}</strong> | CLIENTE: <span>${escapar(cliente)}</span></p>
          <p>Data: ${escapar(data)}</p>
        </div>
        <div style="margin-top:10px;">${htmlItens(doc.itens)}</div>
        <p style="text-align:center;margin-top:20px;font-size:10px;">Fim do pedido.</p>
      </section>`;
    }).join('');

    document.body.classList.add('print-mode-producao-lote');
    if (confirmarCiclo) {
      return aguardarImpressaoNavegador().finally(() => {
        document.body.classList.remove('print-mode-producao-lote');
        container.innerHTML = '';
      });
    }
    try {
      window.print();
    } finally {
      document.body.classList.remove('print-mode-producao-lote');
      container.innerHTML = '';
    }
  }

  async function lerMesaServidor(numeroMesa) {
    const snap = await db.ref(`mesas/${numeroMesa}`).once('value');
    const mesa = window.MesaAtomic ? window.MesaAtomic.normalizarMesa(snap.val()) : (snap.val() || { itens: [], cliente: '', abertura: null });
    mesas[numeroMesa] = mesa;
    return mesa;
  }

  function bloquearEnvio(bloqueado) {
    document.querySelectorAll('#btn-enviar-producao-pdv,.btn-kitchen,.btn-bar').forEach(botao => {
      botao.disabled = Boolean(bloqueado);
      botao.style.opacity = bloqueado ? '.65' : '';
    });
  }

  async function reservarConfirmar(numeroMesa, setor = null) {
    const reserva = await window.MesaAtomic.reservarEnvio(numeroMesa, { setor, incluirRascunho: false, origem: 'pdv' });
    if (!reserva.committed) return { reserva };

    const itens = clone(reserva.meta.itens || []);
    const indices = reserva.meta.indices || [];
    const cliente = reserva.meta.cliente || '';
    const porSetor = { cozinha: [], bar: [] };
    itens.forEach(item => {
      const destino = item.setor === 'bar' ? 'bar' : 'cozinha';
      const copia = { ...item, envioId: reserva.envioId };
      delete copia.envioPendenteId;
      delete copia.envioReservadoEm;
      porSetor[destino].push(copia);
    });

    const criadoEm = Date.now();
    const atualizacoes = {
      [`mesas/${numeroMesa}/bloqueioOperacional/ativo`]: false,
      [`mesas/${numeroMesa}/bloqueioOperacional/liberadoEm`]: criadoEm,
      [`mesas/${numeroMesa}/bloqueioOperacional/motivoLiberacao`]: 'envio_confirmado'
    };
    Object.entries(porSetor).forEach(([destino, lista]) => {
      agruparPorVia(lista).forEach(grupo => {
        if (!grupo.itens.length) return;
        const pedidoRef = db.ref('pedidosProducao').push();
        atualizacoes[`pedidosProducao/${pedidoRef.key}`] = {
          chave: pedidoRef.key, mesa: numeroMesa, cliente, setor: destino, itens: grupo.itens,
          ...(grupo.titulo ? { titulo: grupo.titulo } : {}),
          envioId: reserva.envioId,
          status: 'recebido', origem: 'pdv', criadoEm, atualizadoEm: criadoEm
        };
      });
    });
    indices.forEach(index => {
      atualizacoes[`mesas/${numeroMesa}/itens/${index}/enviado`] = true;
      atualizacoes[`mesas/${numeroMesa}/itens/${index}/rascunho`] = false;
      atualizacoes[`mesas/${numeroMesa}/itens/${index}/envioId`] = reserva.envioId;
      atualizacoes[`mesas/${numeroMesa}/itens/${index}/envioPendenteId`] = null;
      atualizacoes[`mesas/${numeroMesa}/itens/${index}/envioReservadoEm`] = null;
    });
    await db.ref('/').update(atualizacoes);
    await lerMesaServidor(numeroMesa);
    if (typeof gerarMesas === 'function') gerarMesas();
    if (typeof renderizarComanda === 'function') renderizarComanda();
    return { reserva, porSetor, cliente, criadoEm };
  }

  async function imprimirSetores(numeroMesa, cliente, porSetor, criadoEm = Date.now()) {
    const documentos = [];
    for (const [setor, itens] of Object.entries(porSetor)) {
      agruparPorVia(itens).forEach(grupo => {
        if (grupo.itens.length) documentos.push({ setor, numeroMesa, cliente, itens: grupo.itens, criadoEm, ...(grupo.titulo ? { titulo: grupo.titulo } : {}) });
      });
    }
    return imprimirLote(documentos);
  }
  window.enviarProducaoCompletaPdv = async function enviarProducaoCompletaPdv() {
    if (!mesaAtualSelecionada) return alert('Selecione uma mesa!');
    if (!window.MesaAtomic) return alert('A proteção de concorrência ainda está carregando. Tente novamente em um instante.');
    const numeroMesa = mesaAtualSelecionada;
    bloquearEnvio(true);
    let resultado = null;
    try {
      resultado = await reservarConfirmar(numeroMesa, null);
      if (!resultado.reserva.committed) {
        if (resultado.reserva.motivo === 'sem_itens') return alert('Não há itens novos para enviar à produção.');
        return alert('A mesa está concluindo outra operação. Aguarde um instante e tente novamente.');
      }
      await imprimirSetores(numeroMesa, resultado.cliente, resultado.porSetor, resultado.criadoEm);
    } catch (erro) {
      console.error('Falha no envio completo da produção:', erro);
      if (resultado?.reserva?.envioId) {
        try { await window.MesaAtomic.cancelarBloqueio(numeroMesa, resultado.reserva.envioId, 'falha_producao_pdv'); } catch (_) {}
      }
      alert('Não foi possível enviar o pedido para produção. A comanda foi mantida para nova tentativa.');
    } finally {
      bloquearEnvio(false);
    }
  };

  window.imprimirProducao = async function imprimirProducaoSeguro(setor, reimprimirTudo) {
    if (!mesaAtualSelecionada) return alert('Selecione uma mesa!');
    const numeroMesa = mesaAtualSelecionada;
    if (reimprimirTudo) {
      const dadosMesa = await lerMesaServidor(numeroMesa);
      const itens = (dadosMesa.itens || []).filter(item => (setor === 'bar' ? item.setor === 'bar' : item.setor !== 'bar') && item.enviado === true);
      if (!itens.length) return alert(`Não há itens enviados de ${setor.toUpperCase()} nesta mesa.`);
      prepararImpressao(setor, numeroMesa, dadosMesa.cliente || '', itens, true);
      return imprimirAgora();
    }
    bloquearEnvio(true);
    let resultado = null;
    try {
      resultado = await reservarConfirmar(numeroMesa, setor);
      if (!resultado.reserva.committed) {
        if (resultado.reserva.motivo === 'sem_itens') return alert(`Não há itens novos para ${setor.toUpperCase()} nesta mesa.`);
        return alert('A mesa está concluindo outra operação. Aguarde um instante e tente novamente.');
      }
      prepararImpressao(setor, numeroMesa, resultado.cliente, resultado.porSetor[setor] || [], false, resultado.criadoEm);
      await imprimirAgora();
    } catch (erro) {
      console.error('Falha ao confirmar produção:', erro);
      if (resultado?.reserva?.envioId) {
        try { await window.MesaAtomic.cancelarBloqueio(numeroMesa, resultado.reserva.envioId, 'falha_producao_pdv'); } catch (_) {}
      }
      alert(`Não foi possível enviar para ${setor.toUpperCase()}.`);
    } finally {
      bloquearEnvio(false);
    }
  };

  function instalarBotaoUnico() {
    const area = document.querySelector('.action-buttons');
    if (!area) return;
    const botoes = [...area.querySelectorAll('button')];
    const cozinha = botoes.find(b => b.classList.contains('btn-kitchen') && !/reimprimir/i.test(b.textContent || ''));
    const bar = botoes.find(b => b.classList.contains('btn-bar') && !/reimprimir/i.test(b.textContent || ''));
    if (cozinha) cozinha.style.display = 'none';
    if (bar) bar.style.display = 'none';

    let botao = document.getElementById('btn-enviar-producao-pdv');
    if (!botao) {
      botao = document.createElement('button');
      botao.id = 'btn-enviar-producao-pdv';
      botao.type = 'button';
      botao.className = 'btn btn-production-send';
      botao.innerText = '🖨️ ENVIAR PRODUÇÃO';
      botao.style.gridColumn = '1 / -1';
      botao.style.background = 'var(--primary)';
      botao.style.fontSize = '1rem';
      botao.onclick = () => window.enviarProducaoCompletaPdv();
      const referencia = cozinha || bar || area.querySelector('.btn-close');
      if (referencia) area.insertBefore(botao, referencia);
      else area.appendChild(botao);
    }
  }

  function garantirInterfaceProducao() {
    instalarBotaoUnico();
    setTimeout(instalarBotaoUnico, 250);
    setTimeout(instalarBotaoUnico, 1200);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', garantirInterfaceProducao, { once: true });
  else garantirInterfaceProducao();

  window.PdvProducao = Object.freeze({ prepararImpressao, imprimirAgora, imprimirLote, instalarBotaoUnico, quantidadeSequencias, expandirDocumentosEspeciais });
})();
