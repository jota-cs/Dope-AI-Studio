import os
import json
from datetime import datetime, timezone

class RedditUltimateContentExtractor:
    def __init__(self, driver, subreddit, sort="top", time_filter="week", limit=50, min_upvotes=500, metodo="json"):
        self.driver = driver
        self.subreddit = subreddit
        self.sort = sort
        self.time_filter = time_filter
        self.limit = limit
        self.min_upvotes = min_upvotes
        self.metodo = metodo

    def extrair(self):
        if self.metodo == "tela":
            dados_extraidos = self._extrair_via_tela()
        else:
            dados_extraidos = self._extrair_via_json()

        if dados_extraidos is None:
            return None

        dados_extraidos = sorted(dados_extraidos, key=lambda x: x["upvotes"], reverse=True)
        self._completar_textos(dados_extraidos)
        payload_final = self._estruturar_payload(dados_extraidos)
        self._salvar_json_local(payload_final)
        return payload_final

    def _extrair_via_json(self):
        url = f"https://www.reddit.com/r/{self.subreddit}/{self.sort}.json?t={self.time_filter}&limit={self.limit}"
        print(f"🚀 [MODO JSON] Acessando: {url}")

        self.driver.uc_open_with_reconnect(url, 4)
        self.driver.sleep(2)

        try:
            raw_json_str = self.driver.execute_script("return document.body.innerText;")
            if self._foi_bloqueado(raw_json_str):
                print(f"⛔ Reddit bloqueou o acesso (network security) em r/{self.subreddit}. Aguarde antes de tentar de novo.")
                return None
            resposta_reddit = json.loads(raw_json_str)
        except Exception as e:
            print(f"❌ Erro ao ler JSON em r/{self.subreddit}: {e}")
            return None

        posts_brutos = resposta_reddit.get("data", {}).get("children", [])
        dados = []

        for item in posts_brutos:
            post_data = item.get("data", {})
            if post_data.get("stickied", False):
                continue

            upvotes = post_data.get("score", 0)
            if upvotes >= self.min_upvotes:
                # Texto completo (sem truncar). Em crossposts o corpo fica no post original.
                texto = post_data.get("selftext") or ""
                if not texto:
                    parents = post_data.get("crosspost_parent_list") or []
                    if parents:
                        texto = parents[0].get("selftext") or ""
                dados.append({
                    "reddit_id": post_data.get("id"),
                    "titulo": post_data.get("title"),
                    "upvotes": upvotes,
                    "comentarios": post_data.get("num_comments", 0),
                    "texto_apoio": texto,
                    "link": f"https://www.reddit.com{post_data.get('permalink')}",
                    "url_externa": post_data.get("url")
                })

        return dados

    def _extrair_via_tela(self):
        url = f"https://www.reddit.com/r/{self.subreddit}/{self.sort}/?t={self.time_filter}"
        print(f"🖥️ [MODO TELA] Acessando: {url}")

        self.driver.uc_open_with_reconnect(url, 4)
        self.driver.sleep(3)

        # Rola a página algumas vezes para carregar mais posts no feed visual
        for _ in range(3):
            self.driver.execute_script("window.scrollTo(0, document.body.scrollHeight);")
            self.driver.sleep(2)

        posts_elements = self.driver.find_elements("shreddit-post")
        dados = []

        for post in posts_elements[:self.limit]:
            try:
                upvotes_str = post.get_attribute("score")
                upvotes = int(upvotes_str) if upvotes_str and upvotes_str.lstrip("-").isdigit() else 0

                if upvotes >= self.min_upvotes:
                    raw_id = post.get_attribute("id") or ""
                    permalink = post.get_attribute("permalink") or ""
                    comentarios_str = post.get_attribute("comment-count")

                    dados.append({
                        "reddit_id": raw_id.replace("t3_", ""),
                        "titulo": post.get_attribute("post-title"),
                        "upvotes": upvotes,
                        "comentarios": int(comentarios_str) if comentarios_str and comentarios_str.isdigit() else 0,
                        "texto_apoio": "", # Preenchido depois por _completar_textos (abre a página do post)
                        "link": f"https://www.reddit.com{permalink}",
                        "url_externa": post.get_attribute("content-href") or f"https://www.reddit.com{permalink}"
                    })
            except Exception:
                continue

        return dados

    @staticmethod
    def _foi_bloqueado(texto):
        t = (texto or "")[:300].lower()
        return "blocked by network security" in t or "you've been blocked" in t

    def _completar_textos(self, dados, pausa=3):
        """Abre a página de cada post sem corpo e lê o texto renderizado (validado 10/10 em testes).
        Os endpoints <permalink>.json / by_id / fetch() deram 403 nos testes, então não são usados."""
        pendentes = [p for p in dados if not p["texto_apoio"]]
        if not pendentes:
            return
        print(f"📖 Completando texto de {len(pendentes)} post(s) via página do post...")

        js = """
        var el = document.querySelector('shreddit-post [slot="text-body"]')
              || document.querySelector('div[slot="text-body"]')
              || document.querySelector('shreddit-post div.md');
        return el ? el.innerText : '';
        """
        for p in pendentes:
            try:
                self.driver.uc_open_with_reconnect(p["link"], 3)
                self.driver.sleep(2)
                titulo_pagina = self.driver.execute_script("return document.body.innerText.slice(0, 300);")
                if self._foi_bloqueado(titulo_pagina):
                    print("⛔ Reddit bloqueou o acesso; interrompendo a coleta de textos restantes.")
                    return
                p["texto_apoio"] = (self.driver.execute_script(js) or "").strip()
            except Exception as e:
                print(f"⚠️ Falha ao ler texto de {p['reddit_id']}: {e}")
            self.driver.sleep(pausa)  # pausa anti-rate-limit entre posts

    def _estruturar_payload(self, dados):
        return {
            "subreddit": self.subreddit,
            "metodo_extracao": self.metodo,
            "filtro_aplicado": f"sort={self.sort}&t={self.time_filter}",
            "data_extracao": datetime.now(timezone.utc).isoformat(),
            "total_extraido": len(dados),
            "posts_relevantes": dados
        }

    def _salvar_json_local(self, payload):
        pasta_destino = "output_lotes"
        os.makedirs(pasta_destino, exist_ok=True)
        nome_arquivo = os.path.join(pasta_destino, f"reddit_extracao_{self.subreddit}.json")

        with open(nome_arquivo, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=4)

        print(f"✅ Lote pronto ({self.metodo})! {payload['total_extraido']} posts salvos em '{nome_arquivo}'.")