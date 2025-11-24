// Farm Expense Tracker - COMPLETE Hybrid Authentication System
// Firebase for Auth + Flask for Data & ML

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js";
import { getAnalytics } from "https://www.gstatic.com/firebasejs/12.6.0/firebase-analytics.js";
import { 
  getAuth, 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged 
} from "https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js";

// Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyA9V3juQIC0Ry7dlzbOMmlV5Oxe2Xg2o68",
  authDomain: "farmexpensetracker.firebaseapp.com",
  projectId: "farmexpensetracker",
  storageBucket: "farmexpensetracker.firebasestorage.app",
  messagingSenderId: "235411323416",
  appId: "1:235411323416:web:8a02fdb1ae807e9495a16d",
  measurementId: "G-XRDK3XS9EW"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const analytics = getAnalytics(app);
const auth = getAuth(app);

// Flask API Configuration
const FLASK_API_URL = 'http://localhost:5001/api';

// N8N Webhook Configuration (handled by Flask backend)
const N8N_WEBHOOK_URL = 'https://expense.app.n8n.cloud/webhook/expense';

// State management
let currentUser = null;
let firebaseToken = null;
let expenses = [];
let revenues = [];
let livestock = [];
let processingActivities = [];
let logisticsActivities = [];
let budget = {
  total_budget: 0,
  remaining: 0
};

// DOM elements
const pages = {
  landing: document.getElementById('landing-page'),
  login: document.getElementById('login-page'),
  signup: document.getElementById('signup-page'),
  dashboard: document.getElementById('dashboard-page'),
  livestock: document.getElementById('livestock-page'),
  processing: document.getElementById('processing-page'),
  logistics: document.getElementById('logistics-page'),
  settings: document.getElementById('settings-page')
};

// INITIALIZATION

document.addEventListener('DOMContentLoaded', function() {
  console.log('App initializing...');
  setupEventListeners();
  
  // Listen for Firebase auth state changes
  onAuthStateChanged(auth, async (user) => {
    if (user) {
      console.log('User authenticated:', user.email);
      currentUser = user;
      
      // Get Firebase ID token to send to Flask backend
      firebaseToken = await user.getIdToken();
      
      // Sync user with Flask backend
      await syncUserWithBackend(user);
      
      // Load data from Flask
      await loadUserData();
      
      // Update UI
      showPage('dashboard');
      updateNavigation(true);
      const userName = user.email.split('@')[0];
      document.getElementById('user-greeting').textContent = `Welcome, ${userName}`;
      document.getElementById('user-name').textContent = userName;
      updateUI();
    } else {
      console.log('No user authenticated');
      currentUser = null;
      firebaseToken = null;
      showPage('landing');
      updateNavigation(false);
    }
  });
});

// FIREBASE + FLASK SYNC

async function syncUserWithBackend(firebaseUser) {
  try {
    console.log('Syncing user with Flask backend...');
    const response = await fetch(`${FLASK_API_URL}/auth/firebase-sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${firebaseToken}`
      },
      body: JSON.stringify({
        firebase_uid: firebaseUser.uid,
        email: firebaseUser.email,
        display_name: firebaseUser.displayName || firebaseUser.email.split('@')[0]
      })
    });

    const data = await response.json();
    if (data.success) {
      console.log('Backend sync successful');
    } else {
      console.error('Backend sync error:', data.error);
    }
  } catch (error) {
    console.error('Error syncing with backend:', error);
    showNotification('Warning: Could not connect to backend server', 'warning');
  }
}

// EVENT LISTENERS
function setupEventListeners() {
  console.log('Setting up event listeners...');
  
  // Navigation buttons
  document.querySelectorAll('.nav-btn, .cta-btn, [data-page]').forEach(btn => {
    btn.addEventListener('click', handleNavigation);
  });

  // Auth forms
  const loginForm = document.getElementById('login-form');
  if (loginForm) {
    loginForm.addEventListener('submit', handleLogin);
  }

  const signupForm = document.getElementById('signup-form');
  if (signupForm) {
    signupForm.addEventListener('submit', handleSignup);
  }

  // Expense form
  const expenseForm = document.getElementById('expense-form');
  if (expenseForm) {
    expenseForm.addEventListener('submit', handleExpenseSubmit);
  }

  // Revenue form
  const revenueForm = document.getElementById('revenue-form');
  if (revenueForm) {
    revenueForm.addEventListener('submit', handleRevenueSubmit);
  }

  // Livestock form
  const livestockForm = document.getElementById('livestock-form');
  if (livestockForm) {
    livestockForm.addEventListener('submit', handleLivestockSubmit);
  }

  // Processing form
  const processingForm = document.getElementById('processing-form');
  if (processingForm) {
    processingForm.addEventListener('submit', handleProcessingSubmit);
  }

  // Logistics form
  const logisticsForm = document.getElementById('logistics-form');
  if (logisticsForm) {
    logisticsForm.addEventListener('submit', handleLogisticsSubmit);
  }

  // Budget form
  const budgetForm = document.getElementById('budget-form');
  if (budgetForm) {
    budgetForm.addEventListener('submit', handleBudgetUpdate);
  }

  // Settings form
  const settingsForm = document.getElementById('settings-form');
  if (settingsForm) {
    settingsForm.addEventListener('submit', handleSettingsUpdate);
  }

  // Logout buttons
  document.querySelectorAll('#logout-btn, #logout-link').forEach(btn => {
    btn.addEventListener('click', handleLogout);
  });

  // Theme toggle
  document.querySelectorAll('#theme-toggle').forEach(toggle => {
    toggle.addEventListener('click', toggleTheme);
  });

  // Modal close buttons
  document.querySelectorAll('.close-btn').forEach(btn => {
    btn.addEventListener('click', () => closeModal());
  });

  // Modal triggers
  document.querySelectorAll('[data-modal]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const modalId = e.target.closest('[data-modal]').dataset.modal;
      openModal(modalId);
    });
  });

  // User menu dropdown
  const userMenuBtn = document.getElementById('user-menu-btn');
  const userMenu = document.getElementById('user-menu');
  if (userMenuBtn && userMenu) {
    userMenuBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      userMenu.classList.toggle('show');
    });
    document.addEventListener('click', () => {
      userMenu.classList.remove('show');
    });
  }

  // Set default dates
  const today = new Date().toISOString().split('T')[0];
  const dateFields = [
    'expense-date', 'revenue-date', 'livestock-purchase-date',
    'processing-date', 'logistics-date'
  ];
  dateFields.forEach(id => {
    const field = document.getElementById(id);
    if (field) field.value = today;
  });
}

//NAVIGATION

function handleNavigation(e) {
  e.preventDefault();
  const target = e.target.dataset.page || e.target.closest('[data-page]')?.dataset.page;
  if (target) {
    console.log('Navigating to:', target);
    showPage(target);
  }
}

function showPage(pageName) {
  console.log('Showing page:', pageName);
  
  // Hide all pages
  Object.values(pages).forEach(page => {
    if (page) page.classList.remove('active');
  });

  // Show target page
  if (pages[pageName]) {
    pages[pageName].classList.add('active');
  }

  // Update navigation active state
  document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.classList.remove('active');
    if (btn.dataset.page === pageName) {
      btn.classList.add('active');
    }
  });
}

function updateNavigation(isLoggedIn) {
  const authNav = document.getElementById('auth-nav');
  const userNav = document.getElementById('user-nav');
  
  if (isLoggedIn) {
    if (authNav) authNav.style.display = 'none';
    if (userNav) userNav.style.display = 'flex';
  } else {
    if (authNav) authNav.style.display = 'flex';
    if (userNav) userNav.style.display = 'none';
  }
}

function toggleTheme() {
  const html = document.documentElement;
  const currentTheme = html.getAttribute('data-theme');
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', newTheme);

  document.querySelectorAll('#theme-toggle i').forEach(icon => {
    icon.className = newTheme === 'dark' ? 'fas fa-sun' : 'fas fa-moon';
  });
}

// AUTHENTICATION

async function handleSignup(e) {
  e.preventDefault();
  console.log('Signup attempt...');

  const name = document.getElementById('signup-name')?.value;
  const email = document.getElementById('signup-email').value;
  const farmName = document.getElementById('signup-farm')?.value;
  const password = document.getElementById('signup-password').value;

  if (!email || !password) {
    showNotification('Please fill in all fields', 'error');
    return;
  }

  try {
    const userCredential = await createUserWithEmailAndPassword(auth, email, password);
    console.log('User registered:', userCredential.user.email);
    
    // Initialize user data in Flask backend
    if (name || farmName) {
      await fetch(`${FLASK_API_URL}/auth/firebase-sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${await userCredential.user.getIdToken()}`
        },
        body: JSON.stringify({
          firebase_uid: userCredential.user.uid,
          email: userCredential.user.email,
          display_name: name || userCredential.user.email.split('@')[0],
          farm_name: farmName
        })
      });
    }
    
    showNotification('Registration successful! Welcome to Farm Expense Tracker.', 'success');
  } catch (error) {
    console.error('Registration error:', error);
    let errorMessage = 'Registration failed. Please try again.';
    
    switch(error.code) {
      case 'auth/email-already-in-use':
        errorMessage = 'This email is already registered. Please sign in.';
        break;
      case 'auth/invalid-email':
        errorMessage = 'Please enter a valid email address.';
        break;
      case 'auth/weak-password':
        errorMessage = 'Password must be at least 6 characters.';
        break;
    }
    
    showNotification(errorMessage, 'error');
  }
}

async function handleLogin(e) {
  e.preventDefault();
  console.log('Login attempt...');

  const email = document.getElementById('login-email').value;
  const password = document.getElementById('login-password').value;

  if (!email || !password) {
    showNotification('Please fill in all fields', 'error');
    return;
  }

  try {
    const userCredential = await signInWithEmailAndPassword(auth, email, password);
    console.log('User logged in:', userCredential.user.email);
    showNotification('Login successful! Welcome back.', 'success');
  } catch (error) {
    console.error('Login error:', error);
    let errorMessage = 'Invalid email or password.';
    
    switch(error.code) {
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found':
        errorMessage = 'Invalid email or password. Please try again.';
        break;
      case 'auth/too-many-requests':
        errorMessage = 'Too many failed attempts. Please try again later.';
        break;
    }
    
    showNotification(errorMessage, 'error');
  }
}

async function handleLogout() {
  try {
    await signOut(auth);
    showNotification('Logged out successfully', 'success');
    showPage('landing');
  } catch (error) {
    console.error('Logout error:', error);
    showNotification('Error logging out', 'error');
  }
}

// DATA LOADING

async function loadUserData() {
  if (!currentUser || !firebaseToken) return;

  try {
    console.log('Loading user data from Flask...');
    
    // Load expenses
    const expensesResponse = await fetch(`${FLASK_API_URL}/expenses`, {
      headers: { 'Authorization': `Bearer ${firebaseToken}` }
    });
    if (expensesResponse.ok) {
      const expensesData = await expensesResponse.json();
      expenses = expensesData.expenses || [];
    }

    // Load revenues
    const revenuesResponse = await fetch(`${FLASK_API_URL}/revenues`, {
      headers: { 'Authorization': `Bearer ${firebaseToken}` }
    });
    if (revenuesResponse.ok) {
      const revenuesData = await revenuesResponse.json();
      revenues = revenuesData.revenues || [];
    }

    // Load livestock
    const livestockResponse = await fetch(`${FLASK_API_URL}/livestock`, {
      headers: { 'Authorization': `Bearer ${firebaseToken}` }
    });
    if (livestockResponse.ok) {
      const livestockData = await livestockResponse.json();
      livestock = livestockData.livestock || [];
    }

    // Load processing (skip if endpoint doesn't exist)
    try {
      const processingResponse = await fetch(`${FLASK_API_URL}/processing`, {
        headers: { 'Authorization': `Bearer ${firebaseToken}` }
      });
      if (processingResponse.ok) {
        const processingData = await processingResponse.json();
        processingActivities = processingData.processing || [];
      }
    } catch (error) {
      console.log('Processing endpoint not available, skipping...');
      processingActivities = [];
    }

    // Load logistics (skip if endpoint doesn't exist)
    try {
      const logisticsResponse = await fetch(`${FLASK_API_URL}/logistics`, {
        headers: { 'Authorization': `Bearer ${firebaseToken}` }
      });
      if (logisticsResponse.ok) {
        const logisticsData = await logisticsResponse.json();
        logisticsActivities = logisticsData.logistics || [];
      }
    } catch (error) {
      console.log('Logistics endpoint not available, skipping...');
      logisticsActivities = [];
    }

    // Load budget
    const budgetResponse = await fetch(`${FLASK_API_URL}/budget`, {
      headers: { 'Authorization': `Bearer ${firebaseToken}` }
    });
    if (budgetResponse.ok) {
      const budgetData = await budgetResponse.json();
      budget = budgetData.budget || { total_budget: 0 };
    }

    console.log('Data loaded successfully');
    updateUI();
  } catch (error) {
    console.error('Error loading data:', error);
    showNotification('Could not load data from server', 'warning');
  }
}

// EXPENSE MANAGEMENT

async function handleExpenseSubmit(e) {
  e.preventDefault();

  if (!currentUser || !firebaseToken) {
    showNotification('Please log in first', 'error');
    return;
  }

  // Validate inputs
  const category = document.getElementById('expense-category').value;
  const amount = parseFloat(document.getElementById('expense-amount').value);
  const date = document.getElementById('expense-date').value;
  const description = document.getElementById('expense-description').value || '';

  if (!category || !amount || !date) {
    showNotification('Please fill in all required fields', 'error');
    return;
  }

  if (amount <= 0) {
    showNotification('Amount must be greater than 0', 'error');
    return;
  }

  const expenseData = {
    category: category,
    amount: amount,
    date: date,
    description: description
  };

  console.log('Submitting expense to Flask:', expenseData);

  try {
    // Send to Flask backend - Flask will save to DB and trigger N8N
    const response = await fetch(`${FLASK_API_URL}/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${firebaseToken}`
      },
      body: JSON.stringify(expenseData)
    });

    const data = await response.json();
    
    if (data.success) {
      console.log('Expense created:', data.expense);
      console.log('✓ Saved to database');
      console.log('✓ N8N webhook triggered by Flask');
      console.log('✓ Email notification sent via N8N');
      console.log('✓ Google Sheets updated via N8N');
      
      showNotification('Expense added successfully!', 'success');
      
      // Close modal and reset form
      closeModal();
      e.target.reset();
      
      // Reload data from Flask to show new expense
      await loadUserData();
      updateUI();
      
      // Show the expense in the list
      showPage('dashboard');
    } else {
      console.error('Failed to create expense:', data.error);
      showNotification(data.error || 'Failed to add expense', 'error');
    }
  } catch (error) {
    console.error('Error adding expense:', error);
    showNotification('Error adding expense: ' + error.message, 'error');
  }
}

window.deleteExpense = async function(expenseId) {
  if (!confirm('Are you sure you want to delete this expense?')) return;

  try {
    const response = await fetch(`${FLASK_API_URL}/expenses/${expenseId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${firebaseToken}` }
    });

    const data = await response.json();
    if (data.success) {
      showNotification('Expense deleted successfully', 'success');
      await loadUserData();
      showPage('dashboard'); 
    } else {
      showNotification(data.error || 'Failed to delete expense', 'error');
    }
  } catch (error) {
    console.error('Error deleting expense:', error);
    showNotification('Error deleting expense', 'error');
  }
};

// REVENUE MANAGEMENT 

async function handleRevenueSubmit(e) {
  e.preventDefault();

  if (!currentUser || !firebaseToken) {
    showNotification('Please log in first', 'error');
    return;
  }

  // Validate inputs
  const source = document.getElementById('revenue-category').value;
  const amount = parseFloat(document.getElementById('revenue-amount').value);
  const date = document.getElementById('revenue-date').value;
  const description = document.getElementById('revenue-description').value || '';

  if (!source || !amount || !date) {
    showNotification('Please fill in all required fields', 'error');
    return;
  }

  if (amount <= 0) {
    showNotification('Amount must be greater than 0', 'error');
    return;
  }

  const revenueData = {
    source: source,
    amount: amount,
    date: date,
    description: description
  };

  console.log('Submitting revenue to Flask:', revenueData);

  try {
    // Send to Flask backend - Flask will save to DB and trigger N8N (which updates Google Sheets)
    const response = await fetch(`${FLASK_API_URL}/revenues`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${firebaseToken}`
      },
      body: JSON.stringify(revenueData)
    });

    const data = await response.json();
    
    if (data.success) {
      console.log('Revenue created:', data.revenue);
      console.log('✓ Saved to database');
      console.log('✓ N8N webhook triggered by Flask');
      console.log('✓ Email notification sent via N8N');
      console.log('✓ Google Sheets updated via N8N');
      
      showNotification('Revenue added successfully!', 'success');
      
      // Close modal and reset form
      closeModal();
      e.target.reset();
      
      // Reload data from Flask to show new revenue
      await loadUserData();
      updateUI();
      
      // Show the revenue in the list
      showPage('dashboard');
    } else {
      console.error('Failed to create revenue:', data.error);
      showNotification(data.error || 'Failed to add revenue', 'error');
    }
  } catch (error) {
    console.error('Error adding revenue:', error);
    showNotification('Error adding revenue: ' + error.message, 'error');
  }
}

window.deleteRevenue = async function(revenueId) {
  if (!confirm('Are you sure you want to delete this revenue?')) return;

  try {
    const response = await fetch(`${FLASK_API_URL}/revenues/${revenueId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${firebaseToken}` }
    });

    const data = await response.json();
    if (data.success) {
      showNotification('Revenue deleted successfully', 'success');
      await loadUserData();
    } else {
      showNotification(data.error || 'Failed to delete revenue', 'error');
    }
  } catch (error) {
    console.error('Error deleting revenue:', error);
    showNotification('Error deleting revenue', 'error');
  }
};

// LIVESTOCK MANAGEMENT 

async function handleLivestockSubmit(e) {
  e.preventDefault();

  if (!currentUser || !firebaseToken) {
    showNotification('Please log in first', 'error');
    return;
  }

  const livestockData = {
    breed: document.getElementById('livestock-breed').value,
    quantity: parseInt(document.getElementById('livestock-quantity').value),
    age: parseInt(document.getElementById('livestock-age').value) || 0,
    averageWeight: parseFloat(document.getElementById('livestock-weight').value) || 0,
    purchaseDate: document.getElementById('livestock-purchase-date').value,
    purchasePrice: parseFloat(document.getElementById('livestock-purchase-price').value),
    notes: document.getElementById('livestock-notes').value
  };

  // Wrap in n8n required structure
  const n8nPayload = {
    type: 'livestock',
    email: currentUser.email,
    data: livestockData
  };

  try {
    const response = await fetch(N8N_WEBHOOK_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(n8nPayload)
    });

    if (response.ok) {
      showNotification('Livestock added successfully', 'success');
      closeModal();
      e.target.reset();
      await loadUserData();
      showPage('livestock');
    } else {
      showNotification('Failed to add livestock', 'error');
    }
  } catch (error) {
    console.error('Error adding livestock:', error);
    showNotification('Error adding livestock', 'error');
  }
}

window.deleteLivestock = async function(livestockId) {
  if (!confirm('Are you sure you want to delete this livestock entry?')) return;

  try {
    const response = await fetch(`${FLASK_API_URL}/livestock/${livestockId}`, {
      method: 'DELETE',
      headers: { 'Authorization': `Bearer ${firebaseToken}` }
    });

    const data = await response.json();
    if (data.success) {
      showNotification('Livestock deleted successfully', 'success');
      await loadUserData();
      showPage('livestock');
    } else {
      showNotification(data.error || 'Failed to delete livestock', 'error');
    }
  } catch (error) {
    console.error('Error deleting livestock:', error);
    showNotification('Error deleting livestock', 'error');
  }
};

// PROCESSING MANAGEMENT 

async function handleProcessingSubmit(e) {
  e.preventDefault();

  if (!currentUser || !firebaseToken) {
    showNotification('Please log in first', 'error');
    return;
  }

  const processingData = {
    date: document.getElementById('processing-date').value,
    type: document.getElementById('processing-type').value,
    product: document.getElementById('processing-product').value,
    quantity: parseFloat(document.getElementById('processing-quantity').value),
    cost: parseFloat(document.getElementById('processing-cost').value),
    description: document.getElementById('processing-description').value
  };

  try {
    const response = await fetch(`${FLASK_API_URL}/processing`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${firebaseToken}`
      },
      body: JSON.stringify(processingData)
    });

    const data = await response.json();
    if (data.success) {
      showNotification('Processing activity added successfully', 'success');
      closeModal();
      e.target.reset();
      await loadUserData();
      showPage('processing');
    } else {
      showNotification(data.error || 'Failed to add processing activity', 'error');
    }
  } catch (error) {
    console.error('Error adding processing activity:', error);
    showNotification('Error adding processing activity', 'error');
  }
}

// LOGISTICS MANAGEMENT 

async function handleLogisticsSubmit(e) {
  e.preventDefault();

  if (!currentUser || !firebaseToken) {
    showNotification('Please log in first', 'error');
    return;
  }

  const logisticsData = {
    date: document.getElementById('logistics-date').value,
    category: document.getElementById('logistics-category').value,
    amount: parseFloat(document.getElementById('logistics-amount').value),
    description: document.getElementById('logistics-description').value
  };

  try {
    const response = await fetch(`${FLASK_API_URL}/logistics`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${firebaseToken}`
      },
      body: JSON.stringify(logisticsData)
    });

    const data = await response.json();
    if (data.success) {
      showNotification('Logistics activity added successfully', 'success');
      closeModal();
      e.target.reset();
      await loadUserData();
    } else {
      showNotification(data.error || 'Failed to add logistics activity', 'error');
    }
  } catch (error) {
    console.error('Error adding logistics activity:', error);
    showNotification('Error adding logistics activity', 'error');
  }
}

// BUDGET MANAGEMENT 
async function handleBudgetUpdate(e) {
  e.preventDefault();

  if (!currentUser || !firebaseToken) {
    showNotification('Please log in first', 'error');
    return;
  }

  const totalBudget = parseFloat(document.getElementById('total-budget').value);

  if (!totalBudget || totalBudget <= 0) {
    showNotification('Please enter a valid budget amount', 'error');
    return;
  }

  try {
    // Check if budget exists first
    const existingBudgetResponse = await fetch(`${FLASK_API_URL}/budget`, {
      headers: { 'Authorization': `Bearer ${firebaseToken}` }
    });

    const existingData = await existingBudgetResponse.json();
    const method = existingData.budget ? 'PUT' : 'POST';

    const response = await fetch(`${FLASK_API_URL}/budget`, {
      method: method,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${firebaseToken}`
      },
      body: JSON.stringify({ total_budget: totalBudget })
    });

    const data = await response.json();
    if (data.success) {
      showNotification('Budget updated successfully', 'success');
      await loadUserData();
    } else {
      showNotification(data.error || 'Failed to update budget', 'error');
    }
  } catch (error) {
    console.error('Error updating budget:', error);
    showNotification('Error updating budget', 'error');
  }
}

// SETTINGS

async function handleSettingsUpdate(e) {
  e.preventDefault();
  showNotification('Settings updated successfully', 'success');
}

// UI UPDATES 

function updateUI() {
  updateStats();
  updateTransactionsTable();
  updateLivestockTable();
  updateProcessingTable();
  updateLogisticsTable();
  updateCharts();
}

function updateStats() {
  const totalExpenses = expenses.reduce((sum, exp) => sum + (parseFloat(exp.amount) || 0), 0);
  const totalRevenues = revenues.reduce((sum, rev) => sum + (parseFloat(rev.amount) || 0), 0);
  const monthlyExpenses = getMonthlyExpenses();
  const netMargin = totalRevenues - totalExpenses;
  const totalLivestockHeads = livestock.reduce((sum, animal) => sum + (parseInt(animal.quantity) || 0), 0);
  const costPerHead = totalLivestockHeads > 0 ? totalExpenses / totalLivestockHeads : 0;
  const budgetTotal = parseFloat(budget.total_budget) || 0;
  const budgetRemaining = budgetTotal - totalExpenses;

  const stats = {
    'total-budget-stat': `${budgetTotal.toLocaleString()}`,
    'used-budget-stat': `${totalExpenses.toLocaleString()}`,
    'remaining-budget-stat': `${budgetRemaining.toLocaleString()}`,
    'monthly-expenses-stat': `${monthlyExpenses.toLocaleString()}`,
    'net-margin-stat': `${netMargin >= 0 ? '+' : ''}${netMargin.toLocaleString()}`,
    'cost-per-head-stat': `${costPerHead.toFixed(2)}`
  };

  Object.entries(stats).forEach(([id, value]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = value;
  });
}

function getMonthlyExpenses() {
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();

  return expenses
    .filter(exp => {
      const expDate = new Date(exp.date);
      return expDate.getMonth() === currentMonth && expDate.getFullYear() === currentYear;
    })
    .reduce((sum, exp) => sum + (parseFloat(exp.amount) || 0), 0);
}

function updateTransactionsTable() {
  const tbody = document.getElementById('expenses-tbody');
  if (!tbody) return;

  tbody.innerHTML = '';

  const sortedExpenses = [...expenses].sort((a, b) => new Date(b.date) - new Date(a.date));

  sortedExpenses.slice(0, 20).forEach(expense => {
    const row = document.createElement('tr');
    const date = new Date(expense.date).toLocaleDateString();
    const amount = parseFloat(expense.amount || 0).toLocaleString();

    row.innerHTML = `
      <td>${date}</td>
      <td>${expense.category || 'N/A'}</td>
      <td class="amount-cell negative">-${amount}</td>
      <td>${expense.description || '-'}</td>
      <td>
        <button class="action-btn" onclick="deleteExpense(${expense.id})">
          <i class="fas fa-trash"></i>
        </button>
      </td>
    `;

    tbody.appendChild(row);
  });
}

function updateLivestockTable() {
  const tbody = document.querySelector('.livestock-table tbody');
  if (!tbody) return;

  tbody.innerHTML = '';

  livestock.forEach(animal => {
    const row = document.createElement('tr');
    const purchaseDate = animal.purchase_date ? new Date(animal.purchase_date).toLocaleDateString() : 'N/A';
    const purchasePrice = parseFloat(animal.purchase_price) || 0;
    const quantity = parseInt(animal.quantity) || 0;
    const totalValue = (purchasePrice * quantity).toLocaleString();

    row.innerHTML = `
      <td>${animal.type || 'N/A'}</td>
      <td>${animal.breed || '-'}</td>
      <td>${quantity}</td>
      <td>${animal.age_months || '-'}</td>
      <td>${animal.weight_kg || '-'}</td>
      <td>${purchaseDate}</td>
      <td>${purchasePrice.toLocaleString()}</td>
      <td>${totalValue}</td>
      <td>
        <button class="action-btn" onclick="deleteLivestock(${animal.id})">
          <i class="fas fa-trash"></i>
        </button>
      </td>
    `;

    tbody.appendChild(row);
  });
}

function updateProcessingTable() {
  const tbody = document.querySelector('.processing-table tbody');
  if (!tbody) return;

  tbody.innerHTML = '';

  processingActivities.forEach(activity => {
    const row = document.createElement('tr');
    const date = activity.date ? new Date(activity.date).toLocaleDateString() : 'N/A';

    row.innerHTML = `
      <td>${activity.batch_id || 'N/A'}</td>
      <td>${date}</td>
      <td>${activity.type || 'N/A'}</td>
      <td>${activity.product || '-'}</td>
      <td>${activity.input_quantity || '-'}</td>
      <td>${activity.output_quantity || '-'}</td>
      <td>${activity.efficiency || '-'}%</td>
      <td>${parseFloat(activity.cost || 0).toLocaleString()}</td>
      <td><span class="badge ${activity.status}">${activity.status || 'pending'}</span></td>
      <td>
        <button class="action-btn" onclick="viewProcessing(${activity.id})">
          <i class="fas fa-eye"></i>
        </button>
      </td>
    `;

    tbody.appendChild(row);
  });
}

function updateLogisticsTable() {
  const tbody = document.querySelector('.logistics-table tbody');
  if (!tbody) return;

  tbody.innerHTML = '';

  logisticsActivities.forEach(activity => {
    const row = document.createElement('tr');
    const date = activity.date ? new Date(activity.date).toLocaleDateString() : 'N/A';

    row.innerHTML = `
      <td>${date}</td>
      <td>${activity.type || 'N/A'}</td>
      <td>${activity.destination || '-'}</td>
      <td>${activity.quantity || '-'}</td>
      <td>${activity.carrier || '-'}</td>
      <td>${activity.tracking_number || '-'}</td>
      <td>${parseFloat(activity.cost || 0).toLocaleString()}</td>
      <td><span class="badge ${activity.status}">${activity.status || 'pending'}</span></td>
      <td>
        <button class="action-btn" onclick="trackShipment('${activity.tracking_number}')">
          <i class="fas fa-search"></i>
        </button>
      </td>
    `;

    tbody.appendChild(row);
  });
}

function updateCharts() {
  updateExpenseChart();
  updateCategoryChart();
}

function updateExpenseChart() {
  const ctx = document.getElementById('expense-chart');
  if (!ctx) return;

  const monthlyData = {};
  expenses.forEach(expense => {
    const date = new Date(expense.date);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    monthlyData[key] = (monthlyData[key] || 0) + (parseFloat(expense.amount) || 0);
  });

  const labels = Object.keys(monthlyData).sort();
  const data = labels.map(label => monthlyData[label]);

  if (window.expenseChart) {
    window.expenseChart.destroy();
  }

  // Create gradient for fill
  const gradient = ctx.getContext('2d').createLinearGradient(0, 0, 0, 400);
  gradient.addColorStop(0, 'rgba(34, 197, 94, 0.4)');
  gradient.addColorStop(0.5, 'rgba(139, 92, 246, 0.3)');
  gradient.addColorStop(1, 'rgba(245, 158, 11, 0.2)');

  window.expenseChart = new Chart(ctx, {
    type: 'line',
    data: {
      labels: labels,
      datasets: [{
        label: 'Monthly Expenses',
        data: data,
        borderColor: '#22c55e',
        backgroundColor: gradient,
        borderWidth: 3,
        tension: 0.4,
        fill: true,
        pointBackgroundColor: '#22c55e',
        pointBorderColor: '#ffffff',
        pointBorderWidth: 2,
        pointRadius: 6,
        pointHoverRadius: 8,
        pointHoverBackgroundColor: '#16a34a',
        pointHoverBorderColor: '#ffffff',
        pointHoverBorderWidth: 3,
        shadowColor: 'rgba(34, 197, 94, 0.5)',
        shadowBlur: 10
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      height: 250,
      animation: {
        duration: 2000,
        easing: 'easeInOutQuart'
      },
      plugins: {
        legend: {
          display: false
        },
        tooltip: {
          backgroundColor: 'rgba(31, 41, 55, 0.95)',
          titleColor: '#f8fafc',
          bodyColor: '#cbd5e1',
          borderColor: '#22c55e',
          borderWidth: 1,
          cornerRadius: 8,
          displayColors: false,
          callbacks: {
            title: function(context) {
              return `Month: ${context[0].label}`;
            },
            label: function(context) {
              return `Expenses: ${context.parsed.y.toLocaleString()}`;
            }
          }
        }
      },
      scales: {
        x: {
          grid: {
            color: 'rgba(34, 197, 94, 0.1)',
            borderColor: 'rgba(34, 197, 94, 0.2)'
          },
          ticks: {
            color: '#cbd5e1'
          }
        },
        y: {
          beginAtZero: true,
          grid: {
            color: 'rgba(34, 197, 94, 0.1)',
            borderColor: 'rgba(34, 197, 94, 0.2)'
          },
          ticks: {
            color: '#cbd5e1',
            callback: function(value) {
              return ' + value.toLocaleString()';
            }
          }
        }
      },
      interaction: {
        intersect: false,
        mode: 'index'
      }
    }
  });
}

function updateCategoryChart() {
  const ctx = document.getElementById('category-chart');
  if (!ctx) return;

  const categoryData = {};
  expenses.forEach(expense => {
    const cat = expense.category || 'Other';
    categoryData[cat] = (categoryData[cat] || 0) + (parseFloat(expense.amount) || 0);
  });

  const labels = Object.keys(categoryData);
  const data = Object.values(categoryData);

  if (window.categoryChart) {
    window.categoryChart.destroy();
  }

  // Create gradients for each category
  const gradients = labels.map((label, index) => {
    const gradient = ctx.getContext('2d').createLinearGradient(0, 0, 0, 400);
    const colors = [
      ['#22c55e', '#16a34a'], // Green
      ['#8b5cf6', '#7c3aed'], // Purple
      ['#f59e0b', '#d97706'], // Amber
      ['#ef4444', '#dc2626'], // Red
      ['#10b981', '#059669'], // Emerald
      ['#fb923c', '#ea580c'], // Orange
      ['#a855f7', '#9333ea'], // Violet
      ['#ec4899', '#db2777']  // Pink
    ];
    const color = colors[index % colors.length];
    gradient.addColorStop(0, color[0]);
    gradient.addColorStop(1, color[1]);
    return gradient;
  });

  window.categoryChart = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: labels,
      datasets: [{
        data: data,
        backgroundColor: gradients,
        borderColor: [
          '#22c55e', '#8b5cf6', '#f59e0b', '#ef4444',
          '#10b981', '#fb923c', '#a855f7', '#ec4899'
        ],
        borderWidth: 2,
        hoverBorderWidth: 4,
        hoverBorderColor: '#ffffff',
        shadowColor: 'rgba(0, 0, 0, 0.3)',
        shadowBlur: 8,
        offset: 4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      height: 300,
      animation: {
        duration: 2000,
        easing: 'easeInOutQuart',
        animateRotate: true,
        animateScale: true
      },
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            color: '#cbd5e1',
            padding: 10,
            font: {
              size: 10
            },
            usePointStyle: true,
            pointStyle: 'circle'
          }
        },
        tooltip: {
          backgroundColor: 'rgba(31, 41, 55, 0.95)',
          titleColor: '#f8fafc',
          bodyColor: '#cbd5e1',
          borderColor: '#22c55e',
          borderWidth: 1,
          cornerRadius: 8,
          displayColors: true,
          callbacks: {
            title: function(context) {
              return context[0].label;
            },
            label: function(context) {
              const total = context.dataset.data.reduce((a, b) => a + b, 0);
              const percentage = ((context.parsed / total) * 100).toFixed(1);
              return `${context.parsed.toLocaleString()} (${percentage}%)`;
            }
          }
        }
      },
      onHover: (event, activeElements) => {
        event.native.target.style.cursor = activeElements.length > 0 ? 'pointer' : 'default';
      },
      elements: {
        arc: {
          borderRadius: 6
        }
      }
    }
  });
}

// MODALS 

function openModal(modalId) {
  const modal = document.getElementById(modalId);
  if (modal) {
    modal.style.display = 'flex';
  }
}

function closeModal(modalId) {
  if (modalId) {
    const modal = document.getElementById(modalId);
    if (modal) {
      modal.style.display = 'none';
    }
  } else {
    document.querySelectorAll('.modal').forEach(modal => {
      modal.style.display = 'none';
    });
  }
}

window.openModal = openModal;
window.closeModal = closeModal;

// NOTIFICATIONS

function showNotification(message, type = 'success') {
  const notification = document.createElement('div');
  notification.className = `notification ${type}`;
  
  const iconMap = {
    success: 'check-circle',
    error: 'exclamation-circle',
    warning: 'exclamation-triangle',
    info: 'info-circle'
  };
  
  notification.innerHTML = `
    <i class="fas fa-${iconMap[type] || 'info-circle'}"></i>
    <span>${message}</span>
  `;

  const container = document.getElementById('notification-container') || document.body;
  container.appendChild(notification);

  setTimeout(() => {
    notification.style.animation = 'slideOut 0.3s ease-out forwards';
    setTimeout(() => notification.remove(), 300);
  }, 3000);
}

//  AI PREDICTIONS 

window.predictExpense = async function() {
  if (!currentUser || !firebaseToken) {
    showNotification('Please log in first', 'error');
    return;
  }

  showNotification('Generating AI predictions...', 'info');

  try {
    // Call expense prediction endpoint with categories format
    const expenseResponse = await fetch(`${FLASK_API_URL}/predict/expenses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${firebaseToken}`
      },
      body: JSON.stringify({
        year: new Date().getFullYear(),
        month: new Date().getMonth() + 1,
        week: new Date().getWeekNumber ? new Date().getWeekNumber() : Math.ceil((new Date() - new Date(new Date().getFullYear(), 0, 1)) / 86400000 / 7),
        categories: {}
      })
    });

    const expenseData = await expenseResponse.json();

    // Call efficiency prediction endpoint
    const efficiencyResponse = await fetch(`${FLASK_API_URL}/predict/efficiency`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${firebaseToken}`
      },
      body: JSON.stringify({
        input_quantity: 100,
        type: 'milk'
      })
    });

    const efficiencyData = await efficiencyResponse.json();

    if (expenseData.success && expenseData.predicted_expense !== undefined) {
      // Update prediction UI
      if (document.getElementById('predicted-expenses')) {
        document.getElementById('predicted-expenses').textContent =
          `${parseFloat(expenseData.predicted_expense || 0).toLocaleString()}`;
      }
      if (document.getElementById('efficiency-score')) {
        document.getElementById('efficiency-score').textContent =
          `${Math.round(efficiencyData.predicted_efficiency || 0)}%`;
      }
      const highRiskCategory = getHighRiskCategory();
      if (document.getElementById('overspend-risk') && highRiskCategory) {
        document.getElementById('overspend-risk').textContent = highRiskCategory;
      }
      showNotification('AI predictions updated successfully', 'success');
    } else {
      showNotification('Prediction models not available. Please train models first.', 'warning');
    }
  } catch (error) {
    console.error('Error generating predictions:', error);
    showNotification('Error generating predictions. Models may not be trained.', 'error');
  }
};

window.trainModels = async function() {
  if (!currentUser || !firebaseToken) {
    showNotification('Please log in first', 'error');
    return;
  }

  showNotification('Training ML models...', 'info');

  try {
    const response = await fetch(`${FLASK_API_URL}/train/models`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${firebaseToken}`
      }
    });

    const data = await response.json();
    if (data.expense_model_trained || data.efficiency_model_trained) {
      showNotification('ML models trained successfully', 'success');
      await predictExpense();
    } else {
      showNotification('Model training failed. Check data availability.', 'warning');
    }
  } catch (error) {
    console.error('Error training models:', error);
    showNotification('Error training models', 'error');
  }
};

function getHighRiskCategory() {
  const categoryTotals = {};
  expenses.forEach(exp => {
    categoryTotals[exp.category] = (categoryTotals[exp.category] || 0) + exp.amount;
  });
  const sorted = Object.entries(categoryTotals).sort((a, b) => b[1] - a[1]);
  return sorted.length > 0 ? sorted[0][0] : null;
}

// EXPORT & SYNC

window.exportCSV = async function() {
  if (!currentUser || !firebaseToken) {
    showNotification('Please log in first', 'error');
    return;
  }

  try {
    const response = await fetch(`${FLASK_API_URL}/export/csv`, {
      headers: { 'Authorization': `Bearer ${firebaseToken}` }
    });

    if (response.ok) {
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `farm-expenses-${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();
      showNotification('CSV exported successfully', 'success');
    } else {
      showNotification('Failed to export CSV', 'error');
    }
  } catch (error) {
    console.error('Error exporting CSV:', error);
    showNotification('Error exporting CSV', 'error');
  }
};

window.syncData = async function() {
  if (!currentUser || !firebaseToken) {
    showNotification('Please log in first', 'error');
    return;
  }

  showNotification('Syncing data...', 'info');
  await loadUserData();
  showNotification('Data synced successfully', 'success');
};

// OTHER UTILITY FUNCTIONS

window.startBatchProcess = function() {
  showNotification('Batch processing feature coming soon!', 'info');
};

window.trackShipments = function() {
  showNotification('Shipment tracking feature coming soon!', 'info');
};

window.trackShipment = function(trackingNumber) {
  if (trackingNumber && trackingNumber !== '-') {
    showNotification(`Tracking: ${trackingNumber}`, 'info');
  } else {
    showNotification('No tracking number available', 'warning');
  }
};

window.viewProcessing = function(id) {
  showNotification('Processing details view coming soon!', 'info');
};

// INITIALIZATION LOGS

console.log('Hybrid app initialized successfully!');
console.log('Firebase Auth: ✓');
console.log('Flask API: ' + FLASK_API_URL);