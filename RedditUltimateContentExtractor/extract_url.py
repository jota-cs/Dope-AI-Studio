import argparse
import json
import os
import sys

from Reddit.SinglePostExtractor import extrair_post_unico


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


def escrever_json(caminho_output: str, payload: dict) -> None:
    """Garante o diretório pai e grava JSON válido em UTF-8."""
    pasta_pai = os.path.dirname(os.path.abspath(caminho_output))
    if pasta_pai:
        os.makedirs(pasta_pai, exist_ok=True)
    with open(caminho_output, "w", encoding="utf-8") as arquivo:
        json.dump(payload, arquivo, ensure_ascii=False, indent=2)


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    parser = argparse.ArgumentParser(
        description="Extrai um único post do Reddit e salva o resultado em JSON UTF-8."
    )
    parser.add_argument("--url", required=True, help="URL do post do Reddit.")
    parser.add_argument("--output", required=True, help="Caminho do arquivo JSON de saída.")
    args = parser.parse_args()

    carregar_env()
    reddit_user = (os.getenv("REDDIT_USER") or "").strip() or None
    reddit_pass = (os.getenv("REDDIT_PASS") or "").strip() or None

    try:
        post = extrair_post_unico(
            url=args.url,
            reddit_user=reddit_user,
            reddit_pass=reddit_pass,
        )
        escrever_json(args.output, {"ok": True, "post": post})
        print("Arquivo JSON salvo com sucesso.", flush=True)
        return 0
    except Exception as erro:
        mensagem = str(erro).strip() or "Erro inesperado ao extrair post do Reddit."
        print(f"Erro: {mensagem}", flush=True)
        try:
            escrever_json(args.output, {"ok": False, "error": mensagem})
        except Exception as erro_io:
            print(f"Falha ao gravar arquivo de saída: {erro_io}", flush=True)
        return 1


if __name__ == "__main__":
    sys.exit(main())
