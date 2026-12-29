import hashlib
import re
from urllib.parse import urlparse

from OpenDriver import iniciar_driver
from Reddit.Login import fazer_login

MAX_BODY_CHARS = 12000
MAX_COMMENT_CHARS = 800
MAX_TOP_COMMENTS = 5

_RE_COMMENTS_ID = re.compile(r"/comments/([a-z0-9]+)", re.IGNORECASE)
_RE_SUBREDDIT_URL = re.compile(r"/r/([^/?#]+)", re.IGNORECASE)
_RE_HUMAN_NUM = re.compile(r"^\s*(-?\d+(?:[.,]\d+)?)\s*([kmb])?\s*$", re.IGNORECASE)


def _log(mensagem: str) -> None:
    print(mensagem, flush=True)


def validar_url_reddit(url: str) -> str:
    """Valida que a URL usa http/https e pertence a reddit.com, *.reddit.com ou redd.it."""
    if not isinstance(url, str):
        raise ValueError("URL do Reddit inválida.")

    limpa = url.strip()
    if not limpa:
        raise ValueError("Informe uma URL de post do Reddit.")

    parsed = urlparse(limpa)
    if parsed.scheme.lower() not in ("http", "https"):
        raise ValueError("A URL deve começar com http:// ou https://.")

    host = (parsed.hostname or "").lower().rstrip(".")
    host_valido = (
        host == "reddit.com"
        or host.endswith(".reddit.com")
        or host == "redd.it"
    )
    if not host_valido:
        raise ValueError(
            "Domínio não suportado. Use um link de reddit.com ou redd.it."
        )

    return limpa


def _parse_int(valor, padrao: int = 0) -> int:
    if valor is None:
        return padrao
    if isinstance(valor, bool):
        return padrao
    if isinstance(valor, (int, float)):
        return int(valor)

    texto = str(valor).strip()
    if not texto:
        return padrao

    # Formato inteiro simples ou com separador de milhar
    limpo = texto.replace(",", "").replace(" ", "")
    if limpo.lstrip("-").isdigit():
        return int(limpo)

    # Formato abreviado (ex.: 1.2K, 3.4M)
    match = _RE_HUMAN_NUM.match(texto)
    if match:
        numero_str, sufixo = match.groups()
        try:
            numero = float(numero_str.replace(",", "."))
        except ValueError:
            return padrao
        multiplicadores = {"k": 1_000, "m": 1_000_000, "b": 1_000_000_000}
        fator = multiplicadores.get((sufixo or "").lower(), 1)
        return int(numero * fator)

    return padrao


def _normalizar_subreddit(valor: str | None, urls_fallback: list[str]) -> str:
    bruto = (valor or "").strip()
    if bruto:
        sem_prefixo = re.sub(r"^/?r/", "", bruto, flags=re.IGNORECASE).strip("/")
        if sem_prefixo:
            return f"r/{sem_prefixo}"

    for candidato in urls_fallback:
        if not candidato:
            continue
        match = _RE_SUBREDDIT_URL.search(candidato)
        if match:
            return f"r/{match.group(1)}"

    return "r/reddit"


def _normalizar_autor_post(valor: str | None) -> str:
    bruto = (valor or "").strip()
    if not bruto or bruto.lower() in ("[deleted]", "[removed]", "deleted"):
        return "u/anonimo"
    sem_prefixo = re.sub(r"^/?u/", "", bruto, flags=re.IGNORECASE).strip("/")
    return f"u/{sem_prefixo}" if sem_prefixo else "u/anonimo"


def _normalizar_reddit_id(
    raw_id: str | None,
    urls_fallback: list[str],
    url_original: str,
) -> str:
    bruto = (raw_id or "").strip()
    if bruto.lower().startswith("t3_"):
        bruto = bruto[3:]
    if bruto:
        return bruto

    for candidato in urls_fallback:
        if not candidato:
            continue
        match = _RE_COMMENTS_ID.search(candidato)
        if match:
            return match.group(1)

    return hashlib.md5(url_original.encode("utf-8")).hexdigest()[:12]


def _inspecionar_estado_pagina(driver) -> dict:
    js = """
    var bodyEl = document.body;
    var bodyText = bodyEl && bodyEl.innerText ? bodyEl.innerText.slice(0, 2500) : '';
    var lower = bodyText.toLowerCase();
    var href = window.location.href || '';
    var lowerHref = href.toLowerCase();
    var hasPost = !!document.querySelector('shreddit-post');

    var blocked = lower.indexOf('blocked by network security') !== -1
               || lower.indexOf("you've been blocked") !== -1;

    var loginWall = lowerHref.indexOf('/login') !== -1
                 || (!hasPost && (
                     lower.indexOf('log in to reddit') !== -1
                     || lower.indexOf('sign in to reddit') !== -1
                     || lower.indexOf('entrar no reddit') !== -1
                     || lower.indexOf('continue with google') !== -1
                 ));

    var nsfwGate = !!document.querySelector('xpromo-nsfw-blocking-container')
                || (!hasPost && (
                    lower.indexOf('mature content') !== -1
                    || lower.indexOf('must be 18') !== -1
                    || lower.indexOf('over 18') !== -1
                    || lower.indexOf('conteúdo adulto') !== -1
                    || lower.indexOf('conteudo adulto') !== -1
                    || lower.indexOf('maior de 18') !== -1
                    || lower.indexOf('nsfw') !== -1
                ));

    return {
        hasPost: hasPost,
        blocked: blocked,
        loginWall: loginWall,
        nsfwGate: nsfwGate,
        currentUrl: href
    };
    """
    resultado = driver.execute_script(js)
    if not isinstance(resultado, dict):
        return {
            "hasPost": False,
            "blocked": False,
            "loginWall": False,
            "nsfwGate": False,
            "currentUrl": "",
        }
    return resultado


def _expandir_read_more(driver) -> bool:
    """Expande botão 'Read more' / 'Ver mais' dentro de <shreddit-post>, se existir."""
    js = """
    try {
        var post = document.querySelector('shreddit-post');
        if (!post) return false;
        var alvos = [
            'read more',
            'ver mais',
            'show more',
            'mostrar mais',
            'continue reading',
            'ler mais'
        ];
        var botoes = post.querySelectorAll('button, a[role="button"]');
        for (var i = 0; i < botoes.length; i++) {
            var btn = botoes[i];
            if (btn.closest('shreddit-comment')) continue;
            var txt = (btn.innerText || btn.textContent || '').trim().toLowerCase();
            var aria = (btn.getAttribute('aria-label') || '').trim().toLowerCase();
            for (var j = 0; j < alvos.length; j++) {
                if (txt === alvos[j] || aria === alvos[j] || txt.indexOf(alvos[j]) === 0) {
                    btn.click();
                    return true;
                }
            }
        }
        return false;
    } catch (e) {
        return false;
    }
    """
    try:
        clicou = bool(driver.execute_script(js))
        if clicou:
            driver.sleep(0.6)
        return clicou
    except Exception:
        return False


def _extrair_dados_post(driver) -> dict:
    js = """
    var post = document.querySelector('shreddit-post');
    var h1 = document.querySelector('shreddit-post h1') || document.querySelector('h1');
    var canonicalEl = document.querySelector('link[rel="canonical"]');
    var bodyEl = document.querySelector('shreddit-post [slot="text-body"]')
              || document.querySelector('div[slot="text-body"]')
              || document.querySelector('shreddit-post div.md');

    return {
        raw_id: post ? (post.getAttribute('id') || '') : '',
        subreddit_attr: post
            ? (post.getAttribute('subreddit-prefixed-name') || post.getAttribute('subreddit-name') || '')
            : '',
        titulo_attr: post ? (post.getAttribute('post-title') || '') : '',
        titulo_h1: h1 ? (h1.innerText || h1.textContent || '') : '',
        autor_attr: post ? (post.getAttribute('author') || '') : '',
        score_attr: post ? (post.getAttribute('score') || '') : '',
        comments_attr: post ? (post.getAttribute('comment-count') || '') : '',
        permalink_attr: post ? (post.getAttribute('permalink') || '') : '',
        canonical_href: canonicalEl ? (canonicalEl.getAttribute('href') || '') : '',
        current_url: window.location.href || '',
        body_text: bodyEl ? (bodyEl.innerText || bodyEl.textContent || '') : ''
    };
    """
    dados = driver.execute_script(js)
    return dados if isinstance(dados, dict) else {}


def _extrair_top_comments(driver) -> list[dict]:
    """Rola levemente a página e extrai até 5 comentários relevantes."""
    try:
        driver.execute_script("window.scrollBy(0, 900);")
        driver.sleep(1.5)
    except Exception:
        return []

    js = """
    var items = [];
    var seen = {};
    var comments = document.querySelectorAll('shreddit-comment');
    for (var i = 0; i < comments.length; i++) {
        if (items.length >= 5) break;
        var el = comments[i];

        // Ignora respostas aninhadas quando há comentário pai
        if (el.parentElement && el.parentElement.closest('shreddit-comment')) {
            continue;
        }

        // Ignora comentários fixados/stickied
        var stickied = el.hasAttribute('stickied')
                    || el.getAttribute('stickied') === 'true'
                    || el.hasAttribute('is-stickied')
                    || el.getAttribute('is-stickied') === 'true'
                    || el.hasAttribute('pinned')
                    || el.getAttribute('pinned') === 'true'
                    || el.hasAttribute('is-pinned')
                    || el.getAttribute('is-pinned') === 'true';
        var ariaLabel = (el.getAttribute('aria-label') || '').toLowerCase();
        if (stickied || ariaLabel.indexOf('pinned') !== -1 || ariaLabel.indexOf('fixado') !== -1) {
            continue;
        }

        var author = (el.getAttribute('author') || '').trim();
        var authorLower = author.toLowerCase().replace(/^\\/?u\\//i, '');
        if (!author || authorLower === 'automoderator' || authorLower === '[deleted]' || authorLower === '[removed]') {
            continue;
        }

        var bodyEl = el.querySelector('[slot="comment"]')
                  || el.querySelector('div[id$="-post-rtjson-content"]')
                  || el.querySelector('div.md');
        if (!bodyEl || bodyEl.closest('shreddit-comment') !== el) {
            continue;
        }

        var bodyText = (bodyEl.innerText || bodyEl.textContent || '').trim();
        var bodyLower = bodyText.toLowerCase();
        if (!bodyText || bodyLower === '[deleted]' || bodyLower === '[removed]') {
            continue;
        }

        var key = authorLower + '::' + bodyText.slice(0, 80);
        if (seen[key]) continue;
        seen[key] = true;

        var scoreRaw = el.getAttribute('score') || '0';
        items.push({
            author: author,
            body: bodyText,
            ups_raw: scoreRaw
        });
    }
    return items;
    """
    try:
        brutos = driver.execute_script(js) or []
    except Exception:
        return []

    resultado: list[dict] = []
    for item in brutos:
        if len(resultado) >= MAX_TOP_COMMENTS:
            break
        if not isinstance(item, dict):
            continue
        autor = str(item.get("author") or "").strip()
        corpo = str(item.get("body") or "").strip()[:MAX_COMMENT_CHARS]
        if not autor or not corpo:
            continue
        if autor.lower().lstrip("/").removeprefix("u/") == "automoderator":
            continue
        if corpo.lower() in ("[deleted]", "[removed]"):
            continue
        resultado.append(
            {
                "author": autor,
                "body": corpo,
                "ups": _parse_int(item.get("ups_raw"), 0),
            }
        )
    return resultado


def extrair_post_unico(
    url: str,
    reddit_user: str | None = None,
    reddit_pass: str | None = None,
) -> dict:
    """Extrai um único post do Reddit via DOM renderizado (SeleniumBase UC)."""
    url_validada = validar_url_reddit(url)
    user_limpo = (reddit_user or "").strip() or None
    pass_limpa = (reddit_pass or "").strip() or None

    _log("Inicializando navegador Chromium...")
    driver = iniciar_driver()
    try:
        _log(f"Abrindo post do Reddit: {url_validada}")
        driver.uc_open_with_reconnect(url_validada, 4)
        driver.sleep(2.5)

        estado = _inspecionar_estado_pagina(driver)
        precisa_login = (
            estado["blocked"]
            or estado["loginWall"]
            or estado["nsfwGate"]
            or not estado["hasPost"]
        )

        if precisa_login and user_limpo and pass_limpa:
            _log("Acesso restrito ou post não carregado. Tentando login único no Reddit...")
            fazer_login(driver, user_limpo, pass_limpa)
            _log("Reabrindo o post após login...")
            driver.uc_open_with_reconnect(url_validada, 4)
            driver.sleep(2.5)
            estado = _inspecionar_estado_pagina(driver)

        if estado["blocked"]:
            raise RuntimeError(
                "O Reddit bloqueou o acesso (network security). "
                "Aguarde alguns minutos e tente novamente."
            )

        if not estado["hasPost"]:
            if estado["nsfwGate"]:
                raise RuntimeError(
                    "Post protegido por aviso +18 (NSFW). "
                    "Configure REDDIT_USER e REDDIT_PASS no .env para tentar autenticar."
                )
            if estado["loginWall"]:
                raise RuntimeError(
                    "O Reddit exigiu login para visualizar este post. "
                    "Configure REDDIT_USER e REDDIT_PASS no .env."
                )
            raise RuntimeError(
                "Não foi possível localizar o post (<shreddit-post>) na página. "
                "Verifique se o link está correto ou se o post foi removido."
            )

        if _expandir_read_more(driver):
            _log("Texto expandido ('Read more' / 'Ver mais').")

        _log("Extraindo dados principais do post...")
        brutos = _extrair_dados_post(driver)

        permalink_attr = str(brutos.get("permalink_attr") or "").strip()
        canonical_href = str(brutos.get("canonical_href") or "").strip()
        current_url = str(brutos.get("current_url") or "").strip()

        if permalink_attr.startswith("/"):
            link = f"https://www.reddit.com{permalink_attr}"
        elif permalink_attr.startswith(("http://", "https://")):
            link = permalink_attr
        elif canonical_href.startswith(("http://", "https://")):
            link = canonical_href
        else:
            link = current_url or url_validada

        urls_fallback = [permalink_attr, canonical_href, current_url, url_validada]
        reddit_id = _normalizar_reddit_id(
            str(brutos.get("raw_id") or ""),
            urls_fallback,
            url_validada,
        )
        subreddit = _normalizar_subreddit(
            str(brutos.get("subreddit_attr") or ""),
            urls_fallback,
        )

        titulo = str(brutos.get("titulo_attr") or "").strip()
        if not titulo:
            titulo = str(brutos.get("titulo_h1") or "").strip()

        texto_apoio = str(brutos.get("body_text") or "").strip()[:MAX_BODY_CHARS]
        if not titulo and not texto_apoio:
            raise RuntimeError("O post foi encontrado, mas sem título ou conteúdo legível.")
        if not titulo:
            titulo = f"Post {reddit_id}"

        autor = _normalizar_autor_post(str(brutos.get("autor_attr") or ""))
        upvotes = _parse_int(brutos.get("score_attr"), 0)
        comentarios = _parse_int(brutos.get("comments_attr"), 0)

        _log("Extraindo principais comentários...")
        top_comments = _extrair_top_comments(driver)

        _log(f"Post extraído com sucesso: {subreddit} ({len(top_comments)} comentário(s)).")
        return {
            "reddit_id": reddit_id,
            "subreddit": subreddit,
            "titulo": titulo,
            "autor": autor,
            "upvotes": upvotes,
            "comentarios": comentarios,
            "texto_apoio": texto_apoio,
            "link": link,
            "top_comments": top_comments,
        }
    finally:
        _log("Encerrando navegador Chromium...")
        try:
            driver.quit()
        except Exception:
            pass
