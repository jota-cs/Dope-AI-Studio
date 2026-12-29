from selenium.webdriver.common.by import By
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.common.keys import Keys
import time

def fazer_login(driver, user, senha):
    # Força a reconexão automática caso o Reddit levante o desafio anti-bot na primeira tentativa
    driver.uc_open_with_reconnect("https://www.reddit.com/login/", 4)
    
    try:
        username_input = WebDriverWait(driver, 15).until(
            EC.presence_of_element_located((By.ID, "login-username"))
        )
        # username_input.clear()
        username_input.send_keys(user)
        
        password_input = WebDriverWait(driver, 15).until(
            EC.presence_of_element_located((By.ID, "login-password"))
        )
        password_input.send_keys(senha)
        
        password_input.send_keys(Keys.RETURN)
        
        time.sleep(5)
        print("Fluxo de login executado com sucesso.")
        
    except Exception as e:
        print(f"Erro ao tentar realizar o login no Reddit: {e}")