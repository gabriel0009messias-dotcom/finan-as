const USERS_KEY = "financeiro-gr-users-v1";
const SESSION_KEY = "financeiro-gr-session-v1";
const PURCHASES_KEY_PREFIX = "financeiro-gr-purchases-v1:";
const DB_NAME = "financeiro-parcelas-db";
const DB_VERSION = 1;
const STORE_NAME = "app_state";

const authShell = document.getElementById("authShell");
const appShell = document.getElementById("appShell");
const authStatusElement = document.getElementById("authStatus");
const showLoginButton = document.getElementById("showLogin");
const showRegisterButton = document.getElementById("showRegister");
const loginForm = document.getElementById("loginForm");
const registerForm = document.getElementById("registerForm");
const loginEmailInput = document.getElementById("loginEmail");
const loginPasswordInput = document.getElementById("loginPassword");
const registerNameInput = document.getElementById("registerName");
const registerEmailInput = document.getElementById("registerEmail");
const registerPasswordInput = document.getElementById("registerPassword");
const currentUserLabel = document.getElementById("currentUserLabel");
const logoutButton = document.getElementById("logoutButton");

const form = document.getElementById("expenseForm");
const descriptionInput = document.getElementById("description");
const amountInput = document.getElementById("amount");
const installmentsInput = document.getElementById("installments");
const firstPaymentDateInput = document.getElementById("firstPaymentDate");
const paidInstallmentsInput = document.getElementById("paidInstallments");

const installmentsList = document.getElementById("installmentsList");
const totalPendingElement = document.getElementById("totalPending");
const totalPaidElement = document.getElementById("totalPaid");
const totalInstallmentsElement = document.getElementById("totalInstallments");
const totalPurchasesElement = document.getElementById("totalPurchases");
const heroProgressElement = document.getElementById("heroProgress");
const listHintElement = document.getElementById("listHint");
const storageStatusElement = document.getElementById("storageStatus");

const editModal = document.getElementById("editModal");
const closeModalButton = document.getElementById("closeModal");
const cancelEditButton = document.getElementById("cancelEdit");
const editForm = document.getElementById("editForm");
const editIdInput = document.getElementById("editId");
const editDescriptionInput = document.getElementById("editDescription");
const editAmountInput = document.getElementById("editAmount");
const editInstallmentsInput = document.getElementById("editInstallments");
const editFirstPaymentDateInput = document.getElementById("editFirstPaymentDate");
const editPaidInstallmentsInput = document.getElementById("editPaidInstallments");
const exportDataButton = document.getElementById("exportData");
const importDataButton = document.getElementById("importData");
const installAppButton = document.getElementById("installApp");
const importFileInput = document.getElementById("importFile");
const backupStatusElement = document.getElementById("backupStatus");

let purchases = [];
let currentUser = null;
let deferredInstallPrompt = null;
let storageBackend = "localStorage";
let storageError = false;

bindAuthEvents();
bindAppEvents();
setDefaultDate();
setupBackupActions();
setupInstallPrompt();
registerServiceWorker();
initializeApp();

function bindAuthEvents() {
    showLoginButton.addEventListener("click", () => setAuthMode("login"));
    showRegisterButton.addEventListener("click", () => setAuthMode("register"));

    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        await loginUser();
    });

    registerForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        await registerUser();
    });

    logoutButton.addEventListener("click", async () => {
        await logoutUser();
    });
}

function bindAppEvents() {
    form.addEventListener("submit", async (event) => {
        event.preventDefault();

        const purchase = buildPurchaseFromInputs({
            description: descriptionInput.value,
            amount: amountInput.value,
            installments: installmentsInput.value,
            firstPaymentDate: firstPaymentDateInput.value,
            paidInstallments: paidInstallmentsInput.value
        });

        if (!purchase || !currentUser) {
            return;
        }

        purchases.unshift({
            ...purchase,
            id: createId()
        });

        await persistPurchases();
        form.reset();
        installmentsInput.value = "1";
        paidInstallmentsInput.value = "0";
        setDefaultDate();
        render();
    });

    installmentsInput.addEventListener("input", syncPaidLimit);
    paidInstallmentsInput.addEventListener("input", syncPaidLimit);
    editInstallmentsInput.addEventListener("input", syncEditPaidLimit);
    editPaidInstallmentsInput.addEventListener("input", syncEditPaidLimit);

    installmentsList.addEventListener("click", async (event) => {
        const button = event.target.closest("button[data-action]");

        if (!button) {
            return;
        }

        const { action, id } = button.dataset;

        if (action === "pay") {
            await markNextInstallmentAsPaid(id);
        }

        if (action === "undo") {
            await undoLastPaidInstallment(id);
        }

        if (action === "edit") {
            openEditModal(id);
        }

        if (action === "delete") {
            await deletePurchase(id);
        }
    });

    editForm.addEventListener("submit", async (event) => {
        event.preventDefault();

        const updatedPurchase = buildPurchaseFromInputs({
            description: editDescriptionInput.value,
            amount: editAmountInput.value,
            installments: editInstallmentsInput.value,
            firstPaymentDate: editFirstPaymentDateInput.value,
            paidInstallments: editPaidInstallmentsInput.value
        });

        if (!updatedPurchase) {
            return;
        }

        purchases = purchases.map((purchase) =>
            purchase.id === editIdInput.value
                ? { ...purchase, ...updatedPurchase }
                : purchase
        );

        await persistPurchases();
        closeEditModal();
        render();
    });

    closeModalButton.addEventListener("click", closeEditModal);
    cancelEditButton.addEventListener("click", closeEditModal);

    editModal.addEventListener("click", (event) => {
        if (event.target === editModal) {
            closeEditModal();
        }
    });

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
            closeEditModal();
        }
    });
}

async function initializeApp() {
    setAuthMode("login");

    try {
        const session = await readJson(SESSION_KEY, null);

        if (session && session.userId) {
            const users = await getUsers();
            currentUser = users.find((user) => user.id === session.userId) || null;
        }

        if (currentUser) {
            purchases = await loadPurchases();
            showApp();
        } else {
            showAuth();
        }
    } catch (error) {
        storageError = true;
        purchases = [];
        currentUser = null;
        console.error("Erro ao iniciar aplicativo:", error);
        showAuth();
    }

    updateStorageStatus();
}

function setAuthMode(mode) {
    const isLogin = mode === "login";
    loginForm.hidden = !isLogin;
    registerForm.hidden = isLogin;
    showLoginButton.classList.toggle("active", isLogin);
    showRegisterButton.classList.toggle("active", !isLogin);
}

async function registerUser() {
    const name = registerNameInput.value.trim();
    const email = normalizeEmail(registerEmailInput.value);
    const password = registerPasswordInput.value;

    if (!name || !email || password.length < 4) {
        alert("Preencha nome, e-mail e uma senha com no minimo 4 caracteres.");
        return;
    }

    const users = await getUsers();
    const alreadyExists = users.some((user) => user.email === email);

    if (alreadyExists) {
        alert("Ja existe um cadastro com esse e-mail.");
        setAuthMode("login");
        loginEmailInput.value = email;
        return;
    }

    const user = {
        id: createId(),
        name,
        email,
        passwordHash: await hashPassword(password),
        createdAt: new Date().toISOString()
    };

    users.push(user);
    await saveUsers(users);
    currentUser = user;
    purchases = [];
    await saveSession(user.id);
    await persistPurchases();

    registerForm.reset();
    updateAuthStatus(`Cadastro criado para ${user.name}. Agora suas compras ficam separadas por usuario.`);
    showApp();
}

async function loginUser() {
    const email = normalizeEmail(loginEmailInput.value);
    const password = loginPasswordInput.value;

    if (!email || !password) {
        alert("Informe o e-mail e a senha.");
        return;
    }

    const users = await getUsers();
    const passwordHash = await hashPassword(password);
    const user = users.find((item) => item.email === email && item.passwordHash === passwordHash);

    if (!user) {
        alert("E-mail ou senha invalidos.");
        return;
    }

    currentUser = user;
    purchases = await loadPurchases();
    await saveSession(user.id);
    loginForm.reset();
    updateAuthStatus(`Voce entrou como ${user.name}.`);
    showApp();
}

async function logoutUser() {
    closeEditModal();
    currentUser = null;
    purchases = [];
    await removeStoredValue(SESSION_KEY);
    showAuth();
}

function showAuth() {
    authShell.hidden = false;
    appShell.hidden = true;
    currentUserLabel.textContent = "Sem usuario";
    updateBackupStatus("Entre com seu cadastro para salvar compras neste aparelho.");
    updateStorageStatus();
}

function showApp() {
    authShell.hidden = true;
    appShell.hidden = false;
    currentUserLabel.textContent = `${currentUser.name} (${currentUser.email})`;
    setDefaultDate();
    render();
    updateStorageStatus();
    updateBackupStatus("Se trocar de aparelho, exporte um backup ou publique esse site online para usar no celular.");
}

function setDefaultDate() {
    if (!firstPaymentDateInput.value) {
        firstPaymentDateInput.value = formatDateForInput(new Date());
    }
}

async function loadPurchases() {
    if (!currentUser) {
        return [];
    }

    const stored = await readJson(getPurchasesKey(currentUser.id), []);
    return Array.isArray(stored) ? stored.map(normalizePurchase).filter(Boolean) : [];
}

async function persistPurchases() {
    if (!currentUser) {
        return;
    }

    try {
        await writeJson(getPurchasesKey(currentUser.id), purchases);
        storageError = false;
    } catch (error) {
        storageError = true;
        console.error("Erro ao salvar compras:", error);
        alert("O navegador bloqueou o salvamento automatico. Exporte um backup para nao perder seus dados.");
    }

    updateStorageStatus();
}

function setupBackupActions() {
    exportDataButton.addEventListener("click", exportPurchases);
    importDataButton.addEventListener("click", () => importFileInput.click());
    importFileInput.addEventListener("change", importPurchasesFromFile);
}

function setupInstallPrompt() {
    if (!installAppButton) {
        return;
    }

    window.addEventListener("beforeinstallprompt", (event) => {
        event.preventDefault();
        deferredInstallPrompt = event;
        installAppButton.hidden = false;
    });

    installAppButton.addEventListener("click", async () => {
        if (!deferredInstallPrompt) {
            updateBackupStatus("No iPhone, use Compartilhar > Adicionar a Tela de Inicio.");
            return;
        }

        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        installAppButton.hidden = true;
    });
}

function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) {
        return;
    }

    window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch((error) => {
            console.error("Erro ao registrar modo offline:", error);
        });
    });
}

function exportPurchases() {
    if (!currentUser) {
        return;
    }

    const backup = {
        version: 2,
        exportedAt: new Date().toISOString(),
        owner: {
            id: currentUser.id,
            name: currentUser.name,
            email: currentUser.email
        },
        purchases
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const dateTag = formatDateForFilename(new Date());

    link.href = url;
    link.download = `financeiro-gr-backup-${currentUser.email}-${dateTag}.json`;
    link.click();
    URL.revokeObjectURL(url);

    updateBackupStatus("Backup exportado. Guarde esse arquivo para restaurar no celular ou em outro navegador.");
}

function importPurchasesFromFile(event) {
    const [file] = event.target.files || [];

    if (!file || !currentUser) {
        return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
        try {
            const parsed = JSON.parse(String(reader.result));
            const imported = Array.isArray(parsed) ? parsed : parsed.purchases;

            if (!Array.isArray(imported)) {
                throw new Error("Formato invalido");
            }

            purchases = imported.map(normalizePurchase).filter(Boolean);
            await persistPurchases();
            render();
            updateBackupStatus("Backup importado com sucesso.");
        } catch (error) {
            console.error("Erro ao importar backup:", error);
            alert("Nao foi possivel importar esse arquivo. Verifique se ele e um backup valido.");
            updateBackupStatus("Falha ao importar backup.");
        } finally {
            importFileInput.value = "";
        }
    };

    reader.readAsText(file);
}

async function getUsers() {
    const users = await readJson(USERS_KEY, []);
    return Array.isArray(users) ? users : [];
}

async function saveUsers(users) {
    await writeJson(USERS_KEY, users);
}

async function saveSession(userId) {
    await writeJson(SESSION_KEY, { userId, savedAt: new Date().toISOString() });
}

function getPurchasesKey(userId) {
    return `${PURCHASES_KEY_PREFIX}${userId}`;
}

function normalizePurchase(item) {
    if (!item || typeof item !== "object") {
        return null;
    }

    const description = String(item.description || "").trim();
    const amount = Number(item.amount);
    const installments = Number(item.installments);
    const paidInstallments = Number(item.paidInstallments);
    const firstPaymentDate = String(item.firstPaymentDate || "");

    if (!description || !firstPaymentDate) {
        return null;
    }

    if (!Number.isFinite(amount) || amount <= 0) {
        return null;
    }

    if (!Number.isInteger(installments) || installments < 1) {
        return null;
    }

    if (!Number.isInteger(paidInstallments) || paidInstallments < 0) {
        return null;
    }

    return {
        description,
        amount,
        installments,
        firstPaymentDate,
        paidInstallments: clamp(paidInstallments, 0, installments),
        id: typeof item.id === "string" && item.id ? item.id : createId()
    };
}

function updateStorageStatus() {
    if (!storageStatusElement) {
        return;
    }

    if (storageError) {
        storageStatusElement.textContent = "Atencao: o navegador nao permitiu salvar automaticamente. Use o backup para nao perder seus dados.";
        return;
    }

    if (!currentUser) {
        storageStatusElement.textContent = "Entre com seu cadastro para salvar as compras neste aparelho.";
        return;
    }

    const count = purchases.length;
    const backendLabel = storageBackend === "indexedDB" ? "neste app com armazenamento reforcado" : "neste navegador";
    storageStatusElement.textContent =
        count === 0
            ? `Sua conta esta pronta para salvar compras ${backendLabel}.`
            : `${count} compra${count === 1 ? "" : "s"} salva${count === 1 ? "" : "s"} para ${currentUser.name} ${backendLabel}.`;
}

function updateBackupStatus(message) {
    if (backupStatusElement) {
        backupStatusElement.textContent = message;
    }
}

function updateAuthStatus(message) {
    if (authStatusElement) {
        authStatusElement.textContent = message;
    }
}

function buildPurchaseFromInputs(values) {
    const description = values.description.trim();
    const amount = Number(values.amount);
    const installments = Number(values.installments);
    const paidInstallments = Number(values.paidInstallments);
    const firstPaymentDate = values.firstPaymentDate;

    if (!description || !firstPaymentDate) {
        alert("Preencha a descricao e a data da primeira parcela.");
        return null;
    }

    if (!Number.isFinite(amount) || amount <= 0) {
        alert("Informe um valor total valido.");
        return null;
    }

    if (!Number.isInteger(installments) || installments < 1) {
        alert("Informe uma quantidade valida de parcelas.");
        return null;
    }

    if (!Number.isInteger(paidInstallments) || paidInstallments < 0 || paidInstallments > installments) {
        alert("Parcelas pagas nao pode ser maior que a quantidade total de parcelas.");
        return null;
    }

    return {
        description,
        amount,
        installments,
        firstPaymentDate,
        paidInstallments
    };
}

function syncPaidLimit() {
    const max = Math.max(Number(installmentsInput.value) || 1, 1);
    paidInstallmentsInput.max = String(max);

    if (Number(paidInstallmentsInput.value) > max) {
        paidInstallmentsInput.value = String(max);
    }
}

function syncEditPaidLimit() {
    const max = Math.max(Number(editInstallmentsInput.value) || 1, 1);
    editPaidInstallmentsInput.max = String(max);

    if (Number(editPaidInstallmentsInput.value) > max) {
        editPaidInstallmentsInput.value = String(max);
    }
}

function render() {
    if (!currentUser) {
        return;
    }

    const purchasesWithMeta = purchases
        .map((purchase) => ({ ...purchase, meta: getPurchaseMeta(purchase) }))
        .sort((a, b) => {
            if (a.meta.isPaid !== b.meta.isPaid) {
                return a.meta.isPaid ? 1 : -1;
            }

            return a.meta.nextPaymentDate.localeCompare(b.meta.nextPaymentDate);
        });

    renderSummary(purchasesWithMeta);
    renderPurchases(purchasesWithMeta);
}

function renderSummary(items) {
    const totals = items.reduce(
        (accumulator, item) => {
            accumulator.pending += item.meta.pendingAmount;
            accumulator.paid += item.meta.paidAmount;
            accumulator.installments += item.installments;
            return accumulator;
        },
        { pending: 0, paid: 0, installments: 0 }
    );

    totalPendingElement.textContent = formatCurrency(totals.pending);
    totalPaidElement.textContent = formatCurrency(totals.paid);
    totalInstallmentsElement.textContent = String(totals.installments);
    totalPurchasesElement.textContent = String(items.length);

    const paidOffCount = items.filter((item) => item.meta.isPaid).length;
    heroProgressElement.textContent = `${items.length} compras cadastradas`;
    listHintElement.textContent =
        items.length === 0
            ? "Nenhuma compra cadastrada"
            : `${paidOffCount} quitadas e ${items.length - paidOffCount} em andamento`;
}

function renderPurchases(items) {
    if (items.length === 0) {
        installmentsList.innerHTML = `
            <div class="empty-state">
                <h3>Nenhuma parcela cadastrada ainda</h3>
                <p>Adicione sua primeira compra para comecar a acompanhar os pagamentos.</p>
            </div>
        `;
        return;
    }

    installmentsList.innerHTML = items.map(renderPurchaseCard).join("");
}

function renderPurchaseCard(purchase) {
    const { meta } = purchase;
    const badgeClass = meta.isPaid ? "done" : "pending";
    const badgeLabel = meta.isPaid ? "Compra quitada" : `${meta.paidInstallments}/${purchase.installments} pagas`;
    const payButtonLabel = meta.isPaid
        ? "Todas pagas"
        : `Marcar ${meta.nextInstallmentNumber}/${purchase.installments} como paga`;
    const undoDisabled = meta.paidInstallments === 0 ? "disabled" : "";
    const payDisabled = meta.isPaid ? "disabled" : "";

    return `
        <article class="purchase-card ${meta.isPaid ? "is-paid" : ""}">
            <div class="card-top">
                <div class="card-title">
                    <h3>${escapeHtml(purchase.description)}</h3>
                    <p>${meta.progressText} | ${meta.nextDateLabel}</p>
                </div>
                <span class="badge ${badgeClass}">${badgeLabel}</span>
            </div>

            <div class="info-grid">
                <div class="info-box">
                    <span>Valor total</span>
                    <strong>${formatCurrency(purchase.amount)}</strong>
                </div>
                <div class="info-box">
                    <span>Valor da parcela atual</span>
                    <strong>${formatCurrency(meta.currentInstallmentAmount)}</strong>
                </div>
                <div class="info-box">
                    <span>Pago ate agora</span>
                    <strong>${formatCurrency(meta.paidAmount)}</strong>
                </div>
                <div class="info-box">
                    <span>Falta pagar</span>
                    <strong>${formatCurrency(meta.pendingAmount)}</strong>
                </div>
            </div>

            <div class="progress-block">
                <div class="progress-meta">
                    <span>Progresso do parcelamento</span>
                    <strong>${meta.progressText}</strong>
                </div>
                <div class="progress-track">
                    <div class="progress-bar" style="width: ${meta.progressPercent}%"></div>
                </div>
            </div>

            <div class="card-actions">
                <button class="btn btn-success" data-action="pay" data-id="${purchase.id}" ${payDisabled}>${payButtonLabel}</button>
                <button class="btn btn-warning" data-action="undo" data-id="${purchase.id}" ${undoDisabled}>Desfazer ultimo pagamento</button>
                <button class="btn btn-ghost" data-action="edit" data-id="${purchase.id}">Atualizar</button>
                <button class="btn btn-danger" data-action="delete" data-id="${purchase.id}">Excluir</button>
            </div>
        </article>
    `;
}

function getPurchaseMeta(purchase) {
    const totalInstallments = purchase.installments;
    const paidInstallments = clamp(purchase.paidInstallments, 0, totalInstallments);
    const currentInstallmentNumber = Math.min(paidInstallments + 1, totalInstallments);
    const nextInstallmentNumber = currentInstallmentNumber;
    const paidAmount = getPaidAmount(purchase.amount, totalInstallments, paidInstallments);
    const pendingAmount = roundCurrency(purchase.amount - paidAmount);
    const progressPercent = (paidInstallments / totalInstallments) * 100;
    const isPaid = paidInstallments === totalInstallments;
    const nextPaymentDate = addMonths(purchase.firstPaymentDate, paidInstallments);
    const currentInstallmentAmount = isPaid
        ? getInstallmentAmount(purchase.amount, totalInstallments, totalInstallments)
        : getInstallmentAmount(purchase.amount, totalInstallments, currentInstallmentNumber);

    return {
        paidInstallments,
        currentInstallmentNumber,
        nextInstallmentNumber,
        currentInstallmentAmount,
        paidAmount,
        pendingAmount,
        progressPercent,
        progressText: `${paidInstallments}/${totalInstallments} parcelas pagas`,
        isPaid,
        nextPaymentDate,
        nextDateLabel: isPaid
            ? `Quitada em ${formatDate(addMonths(purchase.firstPaymentDate, totalInstallments - 1))}`
            : `Proximo vencimento: ${formatDate(nextPaymentDate)}`
    };
}

async function markNextInstallmentAsPaid(id) {
    purchases = purchases.map((purchase) => {
        if (purchase.id !== id || purchase.paidInstallments >= purchase.installments) {
            return purchase;
        }

        return {
            ...purchase,
            paidInstallments: purchase.paidInstallments + 1
        };
    });

    await persistPurchases();
    render();
}

async function undoLastPaidInstallment(id) {
    purchases = purchases.map((purchase) => {
        if (purchase.id !== id || purchase.paidInstallments === 0) {
            return purchase;
        }

        return {
            ...purchase,
            paidInstallments: purchase.paidInstallments - 1
        };
    });

    await persistPurchases();
    render();
}

async function deletePurchase(id) {
    const purchase = purchases.find((item) => item.id === id);

    if (!purchase) {
        return;
    }

    const confirmed = window.confirm(`Deseja excluir a compra "${purchase.description}"?`);

    if (!confirmed) {
        return;
    }

    purchases = purchases.filter((item) => item.id !== id);
    await persistPurchases();
    render();
}

function openEditModal(id) {
    const purchase = purchases.find((item) => item.id === id);

    if (!purchase) {
        return;
    }

    editIdInput.value = purchase.id;
    editDescriptionInput.value = purchase.description;
    editAmountInput.value = String(purchase.amount);
    editInstallmentsInput.value = String(purchase.installments);
    editFirstPaymentDateInput.value = purchase.firstPaymentDate;
    editPaidInstallmentsInput.value = String(purchase.paidInstallments);
    syncEditPaidLimit();

    editModal.classList.add("open");
    editModal.setAttribute("aria-hidden", "false");
}

function closeEditModal() {
    editModal.classList.remove("open");
    editModal.setAttribute("aria-hidden", "true");
    editForm.reset();
}

function getInstallmentAmount(totalAmount, totalInstallments, installmentNumber) {
    const amountInCents = Math.round(totalAmount * 100);
    const baseInstallment = Math.floor(amountInCents / totalInstallments);
    const remainder = amountInCents % totalInstallments;
    const bonus = installmentNumber <= remainder ? 1 : 0;
    return (baseInstallment + bonus) / 100;
}

function getPaidAmount(totalAmount, totalInstallments, paidInstallments) {
    let total = 0;

    for (let installment = 1; installment <= paidInstallments; installment += 1) {
        total += getInstallmentAmount(totalAmount, totalInstallments, installment);
    }

    return roundCurrency(total);
}

function addMonths(dateString, monthsToAdd) {
    const [year, month, day] = dateString.split("-").map(Number);
    const date = new Date(year, month - 1 + monthsToAdd, day);
    return formatDateForInput(date);
}

function formatCurrency(value) {
    return value.toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL"
    });
}

function formatDate(dateString) {
    return new Date(`${dateString}T12:00:00`).toLocaleDateString("pt-BR");
}

function roundCurrency(value) {
    return Math.round(value * 100) / 100;
}

function formatDateForInput(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function formatDateForFilename(date) {
    return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0"),
        String(date.getHours()).padStart(2, "0"),
        String(date.getMinutes()).padStart(2, "0")
    ].join("-");
}

function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
        return window.crypto.randomUUID();
    }

    return `purchase-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
}

function escapeHtml(value) {
    return value
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function normalizeEmail(value) {
    return String(value || "").trim().toLowerCase();
}

async function hashPassword(password) {
    if (window.crypto && window.crypto.subtle) {
        const data = new TextEncoder().encode(password);
        const digest = await window.crypto.subtle.digest("SHA-256", data);
        return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
    }

    return `plain:${password}`;
}

async function readJson(key, fallbackValue) {
    const raw = await readStoredValue(key);

    if (!raw) {
        return fallbackValue;
    }

    try {
        return JSON.parse(raw);
    } catch (error) {
        console.error("Erro ao converter dados salvos:", error);
        storageError = true;
        return fallbackValue;
    }
}

async function writeJson(key, value) {
    await writeStoredValue(key, JSON.stringify(value));
}

async function readStoredValue(key) {
    if (canUseLocalStorage()) {
        storageBackend = "localStorage";
        return localStorage.getItem(key);
    }

    if ("indexedDB" in window) {
        storageBackend = "indexedDB";
        return readFromIndexedDb(key);
    }

    storageError = true;
    return null;
}

async function writeStoredValue(key, value) {
    if (canUseLocalStorage()) {
        storageBackend = "localStorage";
        localStorage.setItem(key, value);
        return;
    }

    if ("indexedDB" in window) {
        storageBackend = "indexedDB";
        await writeToIndexedDb(key, value);
        return;
    }

    throw new Error("Nenhum armazenamento local disponivel.");
}

async function removeStoredValue(key) {
    if (canUseLocalStorage()) {
        storageBackend = "localStorage";
        localStorage.removeItem(key);
        return;
    }

    if ("indexedDB" in window) {
        storageBackend = "indexedDB";
        await deleteFromIndexedDb(key);
        return;
    }

    throw new Error("Nenhum armazenamento local disponivel.");
}

function canUseLocalStorage() {
    try {
        const testKey = `${SESSION_KEY}-test`;
        localStorage.setItem(testKey, "1");
        localStorage.removeItem(testKey);
        return true;
    } catch (error) {
        return false;
    }
}

function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = () => {
            const database = request.result;

            if (!database.objectStoreNames.contains(STORE_NAME)) {
                database.createObjectStore(STORE_NAME);
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("Falha ao abrir banco local."));
    });
}

async function readFromIndexedDb(key) {
    const database = await openDatabase();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, "readonly");
        const store = transaction.objectStore(STORE_NAME);
        const request = store.get(key);

        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error || new Error("Falha ao ler dados locais."));
        transaction.oncomplete = () => database.close();
        transaction.onerror = () => reject(transaction.error || new Error("Falha na leitura local."));
    });
}

async function writeToIndexedDb(key, value) {
    const database = await openDatabase();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        const store = transaction.objectStore(STORE_NAME);

        store.put(value, key);
        transaction.oncomplete = () => {
            database.close();
            resolve();
        };
        transaction.onerror = () => reject(transaction.error || new Error("Falha ao salvar dados locais."));
    });
}

async function deleteFromIndexedDb(key) {
    const database = await openDatabase();

    return new Promise((resolve, reject) => {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        const store = transaction.objectStore(STORE_NAME);

        store.delete(key);
        transaction.oncomplete = () => {
            database.close();
            resolve();
        };
        transaction.onerror = () => reject(transaction.error || new Error("Falha ao remover dados locais."));
    });
}
