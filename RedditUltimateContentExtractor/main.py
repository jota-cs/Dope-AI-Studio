import os
import sys
import time
from OpenDriver import iniciar_driver
from Reddit.Login import fazer_login
from Reddit.ContentExtractor import RedditUltimateContentExtractor

# Lista curada de comunidades (Limite arquitetural: 10 a 15 subreddits)
SUBREDDITS_ALVO = [
    # 1. Ética Duvidosa, Manipulação e Vingança Fria
    {"nome": "UnethicalLifeProTips", "sort": "controversial", "time_filter": "week", "min_upvotes": 300, "metodo": "json"},
    {"nome": "NuclearRevenge", "sort": "top", "time_filter": "month", "min_upvotes": 1000, "metodo": "tela"},
    {"nome": "ProRevenge", "sort": "top", "time_filter": "week", "min_upvotes": 1000, "metodo": "tela"},
    {"nome": "MaliciousCompliance", "sort": "top", "time_filter": "week", "min_upvotes": 1000, "metodo": "tela"},

    # 2. Confissões Sombrias, Culpa e Vilões Inconscientes
    {"nome": "AmITheDevil", "sort": "controversial", "time_filter": "week", "min_upvotes": 200, "metodo": "json"},
    {"nome": "confession", "sort": "top", "time_filter": "week", "min_upvotes": 800, "metodo": "json"},
    {"nome": "TrueOffMyChest", "sort": "top", "time_filter": "week", "min_upvotes": 1000, "metodo": "json"},

    # 3. Relações Tóxicas, Traições e Tabus
    {"nome": "Adultery", "sort": "controversial", "time_filter": "week", "min_upvotes": 50, "metodo": "json"},
    {"nome": "BestofRedditorUpdates", "sort": "top", "time_filter": "week", "min_upvotes": 1500, "metodo": "json"},

    # 4. Submundo Real, Encontros Perturbadores e Paranormal Urbano
    {"nome": "LetsNotMeet", "sort": "top", "time_filter": "month", "min_upvotes": 400, "metodo": "tela"},
    {"nome": "Scams", "sort": "top", "time_filter": "week", "min_upvotes": 300, "metodo": "json"},
    {"nome": "Glitch_in_the_Matrix", "sort": "top", "time_filter": "week", "min_upvotes": 400, "metodo": "tela"}
]
def carregar_env(caminho=".env"):
    """Carrega variáveis de um arquivo .env local (sem dependências externas)."""
    caminho_abs = os.path.join(os.path.dirname(os.path.abspath(__file__)), caminho)
    if not os.path.exists(caminho_abs):
        return
    with open(caminho_abs, encoding="utf-8") as arquivo:
        for linha in arquivo:
            linha = linha.strip()
            if not linha or linha.startswith("#") or "=" not in linha:
                continue
            chave, valor = linha.split("=", 1)
            os.environ.setdefault(chave.strip(), valor.strip().strip('"').strip("'"))


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    carregar_env()
    reddit_user = os.getenv("REDDIT_USER")
    reddit_pass = os.getenv("REDDIT_PASS")
    if not reddit_user or not reddit_pass:
        print("❌ Defina REDDIT_USER e REDDIT_PASS no arquivo .env (veja .env.example).")
        return

    filtro_env = os.getenv("REDDIT_EXTRACTOR_SUBREDDITS", "").strip()
    if filtro_env:
        selecionados = {s.strip().lower() for s in filtro_env.split(",") if s.strip()}
        subreddits_exec = [cfg for cfg in SUBREDDITS_ALVO if cfg["nome"].lower() in selecionados]
        if not subreddits_exec:
            print(f"❌ Nenhum subreddit válido encontrado no filtro: {filtro_env}")
            return
    else:
        subreddits_exec = SUBREDDITS_ALVO

    print(f"🚀 Inicializando o motor Anti-Bot (SeleniumBase) para {len(subreddits_exec)} comunidade(s)...")
    driver = iniciar_driver()
    
    try:
        # 1. Autentica uma única vez na sessão
        fazer_login(driver, reddit_user, reddit_pass)
        
        total_sucesso = 0
        
        # 2. Loop Principal de Extração por Lote
        for index, config in enumerate(subreddits_exec, start=1):
            sub_nome = config["nome"]
            min_up = config["min_upvotes"]
            
            print(f"\n--- [{index}/{len(subreddits_exec)}] Processando r/{sub_nome} (Mín. {min_up} upvotes) ---")
            
            # Try/Except INTERNO: Se um subreddit falhar, não derruba o loop inteiro
            try:
                extrator = RedditUltimateContentExtractor(
                driver=driver,
                subreddit=config["nome"],
                sort=config["sort"],
                time_filter=config["time_filter"],
                limit=50,
                min_upvotes=config["min_upvotes"],
                metodo=config["metodo"]
                )
                
                lote_extraido = extrator.extrair()
                
                if lote_extraido and lote_extraido["total_extraido"] > 0:
                    total_sucesso += 1
                    # (Próximo passo): Aqui entrará a função de disparo POST para a API na Render
                else:
                    print(f"⚠️ Nenhum post atingiu a nota de corte em r/{sub_nome}.")
                    
            except Exception as sub_error:
                print(f"❌ Falha isolada ao processar r/{sub_nome}: {sub_error}")
            
            # 3. Cooldown (Pausa anti-bloqueio entre comunidades)
            if index < len(subreddits_exec):
                print("⏳ Aguardando 5 segundos (Cooldown anti-rate-limit)...")
                time.sleep(5)
                
        print(f"\n🏁 Ciclo finalizado! {total_sucesso}/{len(subreddits_exec)} comunidades extraídas com sucesso.")

    except Exception as e:
        print(f"❌ Erro crítico na infraestrutura do script: {e}")
        
    finally:
        # Garante a limpeza da memória RAM local fechando o Chromium
        print("🛑 Encerrando o driver e limpando processos...")
        driver.quit()

if __name__ == "__main__":
    main()