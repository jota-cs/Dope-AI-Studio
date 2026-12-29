from seleniumbase import Driver

def iniciar_driver():
    # uc=True ativa o motor anti-bot (Undetected)
    # incognito=True mantém a navegação anônima
    driver = Driver(uc=True, incognito=True)
    return driver