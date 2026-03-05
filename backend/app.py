from flask import Flask, jsonify, request, session
from flask_sqlalchemy import SQLAlchemy
from flask_migrate import Migrate
from flask_cors import CORS
from models import db, User, Expense, Revenue, Livestock, Budget, Processing, Logistics
from datetime import datetime, timedelta, date
import json
import os
import requests
from dotenv import load_dotenv
import joblib
import numpy as np
import pandas as pd
import firebase_admin
from firebase_admin import credentials, auth as firebase_auth

# Load environment variables
load_dotenv()

app = Flask(__name__)

# Configuration
app.config['SECRET_KEY'] = os.getenv('SECRET_KEY', 'dev-secret-key-CHANGE-IN-PRODUCTION')
app.config['SQLALCHEMY_DATABASE_URI'] = os.getenv('DATABASE_URL', 'sqlite:///farm_tracker.db')
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
app.config['SESSION_TYPE'] = 'filesystem'
app.config['SESSION_PERMANENT'] = False
app.config['SESSION_COOKIE_SAMESITE'] = 'Lax'
app.config['SESSION_COOKIE_HTTPONLY'] = True

# CORS Configuration
CORS(app, resources={
    r"/api/*": {
        "origins": [
            "http://localhost:8000", "http://127.0.0.1:8000",
            "http://localhost:5500", "http://127.0.0.1:5500",
            "http://localhost:3000", "http://127.0.0.1:3000",
            "http://localhost:8080", "http://127.0.0.1:8080",
            "file://",  # Allow direct file access for development
            "*"  # Allow all origins for development (be careful in production)
        ],
        "methods": ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        "allow_headers": ["Content-Type", "Authorization"],
        "supports_credentials": True
    }
})

# Initialize Firebase Admin SDK
# Credentials are loaded from environment variables – never commit service account keys.
# See README.md for setup instructions.
try:
    _sa_json = os.getenv('FIREBASE_SERVICE_ACCOUNT_JSON')
    _sa_path = os.getenv('FIREBASE_SERVICE_ACCOUNT_PATH', 'firebase-service-account.json')

    if _sa_json:
        # Highest priority: full JSON provided as an environment variable
        cred = credentials.Certificate(json.loads(_sa_json))
    elif os.path.exists(_sa_path):
        # Fallback: local file (path overridable via FIREBASE_SERVICE_ACCOUNT_PATH)
        cred = credentials.Certificate(_sa_path)
    else:
        raise FileNotFoundError(
            "Firebase credentials not found. Set FIREBASE_SERVICE_ACCOUNT_JSON env var "
            "or place the key file at the path given by FIREBASE_SERVICE_ACCOUNT_PATH "
            "(default: firebase-service-account.json). Do NOT commit it. See README.md."
        )

    firebase_admin.initialize_app(cred)
    print(" Firebase Admin SDK initialized successfully")
except Exception as e:
    print(f"WARNING: Firebase Admin SDK initialization failed: {e}")
    print("  Firebase authentication will not be available.")
    print("  Set the FIREBASE_SERVICE_ACCOUNT_JSON environment variable or see README.md.")

# N8N webhook URL
N8N_WEBHOOK_URL = os.getenv('N8N_WEBHOOK_URL', 'https://expense.app.n8n.cloud/webhook/expense')

# Initialize extensions
db.init_app(app)
migrate = Migrate(app, db)

# Load ML model
MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models')
print(f"Looking for models in: {MODEL_DIR}")

try:
    model_path = os.path.join(MODEL_DIR, "expense_model.pkl")
    features_path = os.path.join(MODEL_DIR, "feature_names.pkl")
    metadata_path = os.path.join(MODEL_DIR, "metadata.pkl")
    scaler_path = os.path.join(MODEL_DIR, "scaler.pkl")

    if os.path.exists(model_path):
        model = joblib.load(model_path)
        print(" Expense model loaded successfully")
    else:
        print(f" Expense model file not found: {model_path}")
        model = None

    if os.path.exists(features_path):
        features = joblib.load(features_path)
        print(" Feature names loaded successfully")
    else:
        print(f" Feature names file not found: {features_path}")
        features = None

    if os.path.exists(metadata_path):
        metadata = joblib.load(metadata_path)
        print(" Model metadata loaded successfully")
    else:
        print(f" Model metadata file not found: {metadata_path}")
        metadata = None

    if os.path.exists(scaler_path):
        scaler = joblib.load(scaler_path)
        print(" Scaler loaded successfully")
    else:
        print(f" Scaler file not found: {scaler_path}")
        scaler = None

    if model and features and metadata:
        print("All ML models loaded successfully")
    else:
        print(" Some ML model files are missing")

except Exception as e:
    print(f" Error loading ML models: {e}")
    print("  Prediction endpoint will not be available")
    model = None
    features = None
    metadata = None
    scaler = None

# Firebase authentication decorator

def firebase_auth_required(f):
    """Decorator to verify Firebase ID token"""
    def wrapper(*args, **kwargs):
        auth_header = request.headers.get('Authorization')
        
        if not auth_header or not auth_header.startswith('Bearer '):
            return jsonify({'success': False, 'error': 'No authorization token provided'}), 401
        
        id_token = auth_header.split('Bearer ')[1]
        
        try:
            # Verify the Firebase ID token
            decoded_token = firebase_auth.verify_id_token(id_token)
            request.firebase_uid = decoded_token['uid']
            request.firebase_email = decoded_token.get('email')
            
            # Get or create user in our database
            user = User.query.filter_by(email=request.firebase_email).first()
            if not user:
                # Create user if doesn't exist
                user = User(
                    username=request.firebase_email.split('@')[0],
                    email=request.firebase_email
                )
                user.set_password('firebase-managed')  # Dummy password, not used
                db.session.add(user)
                db.session.commit()
            
            request.user_id = user.id
            request.user = user
            
            return f(*args, **kwargs)
            
        except firebase_auth.InvalidIdTokenError:
            return jsonify({'success': False, 'error': 'Invalid authentication token'}), 401
        except firebase_auth.ExpiredIdTokenError:
            return jsonify({'success': False, 'error': 'Authentication token expired'}), 401
        except Exception as e:
            return jsonify({'success': False, 'error': f'Authentication error: {str(e)}'}), 401
    
    wrapper.__name__ = f.__name__
    return wrapper

# Authentication routes

@app.route('/api/auth/firebase-sync', methods=['POST'])
@firebase_auth_required
def firebase_sync():
    """Sync Firebase user with our database"""
    try:
        data = request.get_json()
        
        # User is already created/retrieved in the decorator
        user = request.user
        
        # Update display name if provided
        if data.get('display_name'):
            user.username = data['display_name']
            db.session.commit()
        
        return jsonify({
            'success': True,
            'message': 'User synced successfully',
            'user': user.to_dict()
        }), 200
        print(f"User email: {request.firebase_email}")
        
    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/auth/me', methods=['GET'])
@firebase_auth_required
def get_current_user():
    """Get current user info"""
    return jsonify({
        'success': True,
        'user': request.user.to_dict()
    }), 200

# Expense routes

@app.route('/api/expenses', methods=['GET'])
@firebase_auth_required
def get_expenses():
    """Get all expenses for current user"""
    expenses = Expense.query.filter_by(user_id=request.user_id).order_by(Expense.date.desc()).all()
    return jsonify({
        'success': True,
        'expenses': [expense.to_dict() for expense in expenses]
    }), 200

@app.route('/api/expenses', methods=['POST'])
@firebase_auth_required
def create_expense():
    """Create new expense"""
    try:
        data = request.get_json()

        required_fields = ['amount', 'category', 'date']
        if not all(k in data for k in required_fields):
            return jsonify({'success': False, 'error': 'Missing required fields'}), 400

        expense = Expense(
            amount=float(data['amount']),
            category=data['category'],
            description=data.get('description', ''),
            date=date.fromisoformat(data['date']),
            user_id=request.user_id
        )

        db.session.add(expense)
        db.session.commit()

        # Send data to N8N webhook (async, don't fail if it errors)
        try:
            n8n_payload = {
                'type': 'expense',
                'email': request.firebase_email,
                'data': {
                    'category': expense.category,
                    'amount': expense.amount,
                    'date': expense.date.isoformat(),
                    'description': expense.description
                }
            }
            print(f"Sending expense webhook to N8N: {N8N_WEBHOOK_URL}")
            print(f"Payload: {n8n_payload}")
            response = requests.post(N8N_WEBHOOK_URL, json=n8n_payload, timeout=5)
            print(f"N8N webhook response: {response.status_code} - {response.text}")
        except Exception as e:
            print(f"N8N webhook failed: {e}")

        return jsonify({
            'success': True,
            'message': 'Expense created successfully',
            'expense': expense.to_dict()
        }), 201

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/expenses/<int:expense_id>', methods=['PUT'])
@firebase_auth_required
def update_expense(expense_id):
    """Update expense"""
    try:
        expense = Expense.query.filter_by(id=expense_id, user_id=request.user_id).first()
        if not expense:
            return jsonify({'success': False, 'error': 'Expense not found'}), 404

        data = request.get_json()

        if 'amount' in data:
            expense.amount = float(data['amount'])
        if 'category' in data:
            expense.category = data['category']
        if 'description' in data:
            expense.description = data['description']
        if 'date' in data:
            expense.date = date.fromisoformat(data['date'])

        db.session.commit()

        return jsonify({
            'success': True,
            'message': 'Expense updated successfully',
            'expense': expense.to_dict()
        }), 200

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/expenses/<int:expense_id>', methods=['DELETE'])
@firebase_auth_required
def delete_expense(expense_id):
    """Delete expense"""
    try:
        expense = Expense.query.filter_by(id=expense_id, user_id=request.user_id).first()
        if not expense:
            return jsonify({'success': False, 'error': 'Expense not found'}), 404

        db.session.delete(expense)
        db.session.commit()

        return jsonify({
            'success': True,
            'message': 'Expense deleted successfully'
        }), 200

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

# Revenue routes

@app.route('/api/revenues', methods=['GET'])
@firebase_auth_required
def get_revenues():
    """Get all revenues for current user"""
    revenues = Revenue.query.filter_by(user_id=request.user_id).order_by(Revenue.date.desc()).all()
    return jsonify({
        'success': True,
        'revenues': [revenue.to_dict() for revenue in revenues]
    }), 200

@app.route('/api/revenues', methods=['POST'])
@firebase_auth_required
def create_revenue():
    """Create new revenue"""
    try:
        data = request.get_json()

        required_fields = ['amount', 'source', 'date']
        if not all(k in data for k in required_fields):
            return jsonify({'success': False, 'error': 'Missing required fields'}), 400

        revenue = Revenue(
            amount=float(data['amount']),
            source=data['source'],
            description=data.get('description', ''),
            date=date.fromisoformat(data['date']),
            user_id=request.user_id
        )

        db.session.add(revenue)
        db.session.commit()

        # Send data to N8N webhook (async, don't fail if it errors)
        try:
            n8n_payload = {
                'type': 'revenue',
                'email': request.firebase_email,
                'data': {
                    'category': revenue.source,
                    'amount': revenue.amount,
                    'date': revenue.date.isoformat(),
                    'description': revenue.description
                }
            }
            requests.post(N8N_WEBHOOK_URL, json=n8n_payload, timeout=5)
        except Exception as e:
            print(f"N8N webhook failed: {e}")

        return jsonify({
            'success': True,
            'message': 'Revenue created successfully',
            'revenue': revenue.to_dict()
        }), 201

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/revenues/<int:revenue_id>', methods=['PUT'])
@firebase_auth_required
def update_revenue(revenue_id):
    """Update revenue"""
    try:
        revenue = Revenue.query.filter_by(id=revenue_id, user_id=request.user_id).first()
        if not revenue:
            return jsonify({'success': False, 'error': 'Revenue not found'}), 404

        data = request.get_json()

        if 'amount' in data:
            revenue.amount = float(data['amount'])
        if 'source' in data:
            revenue.source = data['source']
        if 'description' in data:
            revenue.description = data['description']
        if 'date' in data:
            revenue.date = date.fromisoformat(data['date'])

        db.session.commit()

        return jsonify({
            'success': True,
            'message': 'Revenue updated successfully',
            'revenue': revenue.to_dict()
        }), 200

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/revenues/<int:revenue_id>', methods=['DELETE'])
@firebase_auth_required
def delete_revenue(revenue_id):
    """Delete revenue"""
    try:
        revenue = Revenue.query.filter_by(id=revenue_id, user_id=request.user_id).first()
        if not revenue:
            return jsonify({'success': False, 'error': 'Revenue not found'}), 404

        db.session.delete(revenue)
        db.session.commit()

        return jsonify({
            'success': True,
            'message': 'Revenue deleted successfully'
        }), 200

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

# Processing routes

@app.route('/api/processing', methods=['GET'])
@firebase_auth_required
def get_processing():
    """Get all processing activities for current user"""
    processing = Processing.query.filter_by(user_id=request.user_id).order_by(Processing.date.desc()).all()
    return jsonify({
        'success': True,
        'processing': [item.to_dict() for item in processing]
    }), 200

@app.route('/api/processing', methods=['POST'])
@firebase_auth_required
def create_processing():
    """Create new processing activity"""
    try:
        data = request.get_json()

        required_fields = ['date', 'type', 'product', 'cost']
        if not all(k in data for k in required_fields):
            return jsonify({'success': False, 'error': 'Missing required fields'}), 400

        # Generate batch ID
        batch_id = f"BATCH-{datetime.now().strftime('%Y%m%d')}-{Processing.query.count() + 1}"

        processing = Processing(
            batch_id=batch_id,
            date=date.fromisoformat(data['date']),
            type=data['type'],
            product=data['product'],
            input_quantity=float(data.get('input_quantity', 0)),
            output_quantity=float(data.get('output_quantity', 0)),
            efficiency=float(data.get('efficiency', 0)),
            cost=float(data['cost']),
            status=data.get('status', 'pending'),
            description=data.get('description'),
            user_id=request.user_id
        )

        db.session.add(processing)
        db.session.commit()

        # Send data to N8N webhook (async, don't fail if it errors)
        try:
            n8n_payload = {
                'type': 'processing',
                'email': request.firebase_email,
                'data': {
                    'batch_id': processing.batch_id,
                    'date': processing.date.isoformat(),
                    'type': processing.type,
                    'product': processing.product,
                    'input_quantity': processing.input_quantity,
                    'output_quantity': processing.output_quantity,
                    'efficiency': processing.efficiency,
                    'cost': processing.cost,
                    'status': processing.status,
                    'description': processing.description
                }
            }
            requests.post(N8N_WEBHOOK_URL, json=n8n_payload, timeout=5)
        except Exception as e:
            print(f"N8N webhook failed: {e}")

        return jsonify({
            'success': True,
            'message': 'Processing activity created successfully',
            'processing': processing.to_dict()
        }), 201

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/processing/<int:processing_id>', methods=['DELETE'])
@firebase_auth_required
def delete_processing(processing_id):
    """Delete processing activity"""
    try:
        processing = Processing.query.filter_by(id=processing_id, user_id=request.user_id).first()
        if not processing:
            return jsonify({'success': False, 'error': 'Processing activity not found'}), 404

        db.session.delete(processing)
        db.session.commit()

        return jsonify({
            'success': True,
            'message': 'Processing activity deleted successfully'
        }), 200

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

# Logistics routes

@app.route('/api/logistics', methods=['GET'])
@firebase_auth_required
def get_logistics():
    """Get all logistics activities for current user"""
    logistics = Logistics.query.filter_by(user_id=request.user_id).order_by(Logistics.date.desc()).all()
    return jsonify({
        'success': True,
        'logistics': [item.to_dict() for item in logistics]
    }), 200

@app.route('/api/logistics', methods=['POST'])
@firebase_auth_required
def create_logistics():
    """Create new logistics activity"""
    try:
        data = request.get_json()

        required_fields = ['date', 'type', 'cost']
        if not all(k in data for k in required_fields):
            return jsonify({'success': False, 'error': 'Missing required fields'}), 400

        logistics = Logistics(
            date=date.fromisoformat(data['date']),
            type=data['type'],
            destination=data.get('destination'),
            quantity=float(data.get('quantity', 0)),
            carrier=data.get('carrier'),
            tracking_number=data.get('tracking_number'),
            cost=float(data['cost']),
            status=data.get('status', 'pending'),
            description=data.get('description'),
            user_id=request.user_id
        )

        db.session.add(logistics)
        db.session.commit()

        # Send data to N8N webhook (async, don't fail if it errors)
        try:
            n8n_payload = {
                'type': 'logistics',
                'email': request.firebase_email,
                'data': {
                    'logistics_type': logistics.type,
                    'destination': logistics.destination,
                    'quantity': logistics.quantity,
                    'carrier': logistics.carrier,
                    'tracking_number': logistics.tracking_number,
                    'cost': logistics.cost,
                    'status': logistics.status,
                    'description': logistics.description,
                    'date': logistics.date.isoformat()
                }
            }
            requests.post(N8N_WEBHOOK_URL, json=n8n_payload, timeout=5)
        except Exception as e:
            print(f"N8N webhook failed: {e}")

        return jsonify({
            'success': True,
            'message': 'Logistics activity created successfully',
            'logistics': logistics.to_dict()
        }), 201

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/logistics/<int:logistics_id>', methods=['DELETE'])
@firebase_auth_required
def delete_logistics(logistics_id):
    """Delete logistics activity"""
    try:
        logistics = Logistics.query.filter_by(id=logistics_id, user_id=request.user_id).first()
        if not logistics:
            return jsonify({'success': False, 'error': 'Logistics activity not found'}), 404

        db.session.delete(logistics)
        db.session.commit()

        return jsonify({
            'success': True,
            'message': 'Logistics activity deleted successfully'
        }), 200

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

# Livestock routes

@app.route('/api/livestock', methods=['GET'])
@firebase_auth_required
def get_livestock():
    """Get all livestock for current user"""
    livestock = Livestock.query.filter_by(user_id=request.user_id).order_by(Livestock.created_at.desc()).all()
    return jsonify({
        'success': True,
        'livestock': [item.to_dict() for item in livestock]
    }), 200

@app.route('/api/livestock', methods=['POST'])
@firebase_auth_required
def create_livestock():
    """Create new livestock entry"""
    try:
        data = request.get_json()

        required_fields = ['type', 'quantity']
        if not all(k in data for k in required_fields):
            return jsonify({'success': False, 'error': 'Missing required fields'}), 400

        livestock = Livestock(
            type=data['type'],
            breed=data.get('breed'),
            quantity=int(data['quantity']),
            age_months=int(data['age_months']) if data.get('age_months') else None,
            weight_kg=float(data['weight_kg']) if data.get('weight_kg') else None,
            purchase_date=date.fromisoformat(data['purchase_date']) if data.get('purchase_date') else None,
            purchase_price=float(data['purchase_price']) if data.get('purchase_price') else None,
            notes=data.get('notes'),
            user_id=request.user_id
        )

        db.session.add(livestock)
        db.session.commit()

        # Send data to N8N webhook (async, don't fail if it errors)
        try:
            n8n_payload = {
                'type': 'livestock',
                'email': request.firebase_email,
                'data': {
                    'type': livestock.type,
                    'breed': livestock.breed,
                    'quantity': livestock.quantity,
                    'age': livestock.age_months,
                    'averageWeight': livestock.weight_kg,
                    'purchaseDate': livestock.purchase_date.isoformat() if livestock.purchase_date else None,
                    'purchasePrice': livestock.purchase_price,
                    'notes': livestock.notes
                }
            }
            requests.post(N8N_WEBHOOK_URL, json=n8n_payload, timeout=5)
        except Exception as e:
            print(f"N8N webhook failed: {e}")

        return jsonify({
            'success': True,
            'message': 'Livestock created successfully',
            'livestock': livestock.to_dict()
        }), 201

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/livestock/<int:livestock_id>', methods=['DELETE'])
@firebase_auth_required
def delete_livestock(livestock_id):
    """Delete livestock"""
    try:
        livestock = Livestock.query.filter_by(id=livestock_id, user_id=request.user_id).first()
        if not livestock:
            return jsonify({'success': False, 'error': 'Livestock not found'}), 404

        db.session.delete(livestock)
        db.session.commit()

        return jsonify({
            'success': True,
            'message': 'Livestock deleted successfully'
        }), 200

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

# Budget routes

@app.route('/api/budget', methods=['GET'])
@firebase_auth_required
def get_budget():
    """Get current budget for user"""
    budget = Budget.query.filter_by(user_id=request.user_id).order_by(Budget.created_at.desc()).first()
    if not budget:
        return jsonify({
            'success': True,
            'budget': None
        }), 200

    return jsonify({
        'success': True,
        'budget': budget.to_dict()
    }), 200

@app.route('/api/budget', methods=['POST'])
@firebase_auth_required
def create_budget():
    """Create or update budget"""
    try:
        data = request.get_json()

        if not data or 'total_budget' not in data:
            return jsonify({'success': False, 'error': 'Total budget required'}), 400

        # Delete existing budget
        Budget.query.filter_by(user_id=request.user_id).delete()

        # Create new budget
        start_date = datetime.now().date()
        if data.get('period') == 'yearly':
            end_date = start_date.replace(year=start_date.year + 1)
        else:
            # Monthly - next month
            if start_date.month == 12:
                end_date = start_date.replace(year=start_date.year + 1, month=1)
            else:
                end_date = start_date.replace(month=start_date.month + 1)

        budget = Budget(
            total_budget=float(data['total_budget']),
            remaining_budget=float(data['total_budget']),
            period=data.get('period', 'monthly'),
            start_date=start_date,
            end_date=end_date,
            user_id=request.user_id
        )

        db.session.add(budget)
        db.session.commit()

        return jsonify({
            'success': True,
            'message': 'Budget created successfully',
            'budget': budget.to_dict()
        }), 201

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/budget', methods=['PUT'])
@firebase_auth_required
def update_budget():
    """Update existing budget"""
    try:
        data = request.get_json()

        budget = Budget.query.filter_by(user_id=request.user_id).first()
        if not budget:
            return jsonify({'success': False, 'error': 'No budget found'}), 404

        if 'total_budget' in data:
            budget.total_budget = float(data['total_budget'])
            budget.remaining_budget = float(data['total_budget'])  # Reset remaining budget

        if 'period' in data:
            budget.period = data['period']
            # Recalculate end date
            start_date = budget.start_date
            if data['period'] == 'yearly':
                end_date = start_date.replace(year=start_date.year + 1)
            else:
                if start_date.month == 12:
                    end_date = start_date.replace(year=start_date.year + 1, month=1)
                else:
                    end_date = start_date.replace(month=start_date.month + 1)
            budget.end_date = end_date

        db.session.commit()

        return jsonify({
            'success': True,
            'message': 'Budget updated successfully',
            'budget': budget.to_dict()
        }), 200

    except Exception as e:
        db.session.rollback()
        return jsonify({'success': False, 'error': str(e)}), 500

# Analytics route

@app.route('/api/analytics/summary', methods=['GET'])
@firebase_auth_required
def get_analytics_summary():
    """Get analytics summary"""
    try:
        user_id = request.user_id

        # Get current month expenses
        current_month = datetime.now().replace(day=1)
        next_month = (current_month + timedelta(days=32)).replace(day=1)

        monthly_expenses = Expense.query.filter(
            Expense.user_id == user_id,
            Expense.date >= current_month,
            Expense.date < next_month
        ).all()

        total_expenses = sum(expense.amount for expense in monthly_expenses)

        # Get total livestock value
        livestock_items = Livestock.query.filter_by(user_id=user_id).all()
        total_livestock_value = sum(
            (item.purchase_price or 0) * item.quantity
            for item in livestock_items
        )

        # Get budget info
        budget = Budget.query.filter_by(user_id=user_id).first()
        budget_info = budget.to_dict() if budget else None

        return jsonify({
            'success': True,
            'summary': {
                'total_expenses_month': total_expenses,
                'total_livestock_value': total_livestock_value,
                'livestock_count': sum(item.quantity for item in livestock_items),
                'budget': budget_info
            }
        }), 200

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

# Export endpoint

@app.route('/api/export/csv', methods=['GET'])
@firebase_auth_required
def export_csv():
    """Export user data as CSV"""
    try:
        import io
        import csv

        user_id = request.user_id

        # Get all expenses
        expenses = Expense.query.filter_by(user_id=user_id).order_by(Expense.date.desc()).all()

        # Create CSV in memory
        output = io.StringIO()
        writer = csv.writer(output)

        # Write header
        writer.writerow(['Date', 'Category', 'Amount', 'Description', 'Type'])

        # Write expenses
        for expense in expenses:
            writer.writerow([
                expense.date.isoformat() if expense.date else '',
                expense.category,
                expense.amount,
                expense.description or '',
                'Expense'
            ])

        # Get revenues
        revenues = Revenue.query.filter_by(user_id=user_id).order_by(Revenue.date.desc()).all()

        # Write revenues
        for revenue in revenues:
            writer.writerow([
                revenue.date.isoformat() if revenue.date else '',
                revenue.source,
                revenue.amount,
                revenue.description or '',
                'Revenue'
            ])

        # Get CSV content
        csv_content = output.getvalue()
        output.close()

        # Return as downloadable file
        return csv_content, 200, {
            'Content-Type': 'text/csv',
            'Content-Disposition': f'attachment; filename=farm-data-{datetime.now().strftime("%Y%m%d")}.csv'
        }

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

# ML prediction endpoints

@app.route('/api/predict/expenses', methods=['POST'])
@firebase_auth_required
def predict_expenses():
    """Predict weekly expenses based on user's historical data and patterns"""
    try:
        data = request.get_json()

        # Get user's historical expenses
        user_expenses = Expense.query.filter_by(user_id=request.user_id).order_by(Expense.date.desc()).all()

        if not user_expenses:
            return jsonify({
                'success': True,
                'predicted_expense': 500.0,  # Default prediction for new users
                'note': 'No historical data available, using default prediction'
            }), 200

        # Calculate user's average weekly spending
        total_spent = sum(float(exp.amount or 0) for exp in user_expenses)
        weeks_with_data = len(set(f"{exp.date.year}-{exp.date.isocalendar()[1]:02d}" for exp in user_expenses))
        avg_weekly_spending = total_spent / max(weeks_with_data, 1)

        # Group expenses by week for trend analysis
        weekly_expenses = {}
        for exp in user_expenses:
            week_key = f"{exp.date.year}-{exp.date.isocalendar()[1]:02d}"
            weekly_expenses[week_key] = weekly_expenses.get(week_key, 0) + float(exp.amount or 0)

        # Sort weeks chronologically (oldest first)
        sorted_weeks = sorted(weekly_expenses.keys())

        # Calculate trend (simple linear regression on weekly totals)
        if len(sorted_weeks) >= 2:
            x = list(range(len(sorted_weeks)))
            y = [weekly_expenses[week] for week in sorted_weeks]

            # Simple linear regression
            n = len(x)
            sum_x = sum(x)
            sum_y = sum(y)
            sum_xy = sum(xi * yi for xi, yi in zip(x, y))
            sum_xx = sum(xi * xi for xi in x)

            slope = (n * sum_xy - sum_x * sum_y) / (n * sum_xx - sum_x * sum_x) if (n * sum_xx - sum_x * sum_x) != 0 else 0
            intercept = (sum_y - slope * sum_x) / n

            # Predict next week's spending based on trend
            next_week_index = len(sorted_weeks)
            trend_prediction = slope * next_week_index + intercept
        else:
            trend_prediction = avg_weekly_spending

        # Factor in seasonal variations (month-based)
        current_month = data.get('month', datetime.now().month)
        month_factor = 1.0

        # Higher spending in certain months (planting, harvest, winter feed)
        if current_month in [3, 4, 5]:  # Spring planting
            month_factor = 1.2
        elif current_month in [9, 10, 11]:  # Fall harvest
            month_factor = 1.15
        elif current_month in [12, 1, 2]:  # Winter
            month_factor = 1.1

        # Combine base average with trend and seasonal factors
        base_prediction = avg_weekly_spending
        prediction = (base_prediction * 0.6) + (trend_prediction * 0.3) + (avg_weekly_spending * month_factor * 0.1)

        # Ensure prediction is reasonable
        prediction = max(50, min(float(prediction), 5000))  # Between $50 and $5k

        # Add some randomness to avoid identical predictions (±10%)
        import random
        random.seed(request.user_id + current_month)  # Consistent for same user/month
        variation = random.uniform(0.9, 1.1)
        prediction *= variation

        return jsonify({
            'success': True,
            'predicted_expense': round(prediction, 2),
            'based_on_weeks': weeks_with_data,
            'avg_weekly': round(avg_weekly_spending, 2)
        }), 200

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/predict/efficiency', methods=['POST'])
@firebase_auth_required
def predict_efficiency():
    """Predict processing efficiency"""
    if not model:
        return jsonify({
            'success': False,
            'error': 'ML model not loaded. Please train the model first.'
        }), 500

    try:
        data = request.get_json()

        # Build features for efficiency prediction
        input_quantity = data.get('input_quantity', 100)
        type = data.get('type', 'milk')

        # Get processing data for efficiency prediction
        processing = Processing.query.filter_by(user_id=request.user_id).all()

        # Feature engineering for efficiency prediction
        avg_efficiency = sum(p.efficiency for p in processing) / len(processing) if processing else 0
        processing_count = len(processing)

        prediction_features = {
            'input_quantity': input_quantity,
            'type': type,
            'avg_efficiency': avg_efficiency,
            'processing_count': processing_count
        }

        # For now, return a simple calculation since we don't have a separate efficiency model
        # In a real implementation, you'd have a trained efficiency model
        base_efficiency = 85.0  # Base efficiency percentage
        efficiency_modifier = min(input_quantity / 1000, 1) * 10  # Scale with quantity
        predicted_efficiency = base_efficiency + efficiency_modifier

        return jsonify({
            'predicted_efficiency': round(predicted_efficiency, 2)
        }), 200

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/train/models', methods=['POST'])
@firebase_auth_required
def train_models():
    """Train ML models"""
    try:
        # Train expense prediction model
        expense_trained = train_expense_prediction_model()

        # Train efficiency prediction model
        efficiency_trained = train_efficiency_prediction_model()

        return jsonify({
            'expense_model_trained': expense_trained,
            'efficiency_model_trained': efficiency_trained
        }), 200

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

# ML training functions

def train_expense_prediction_model():
    """Train expense prediction model using weekly expenses data"""
    try:
        # Load weekly expenses data
        csv_path = os.path.join(os.path.dirname(__file__), 'weekly_expenses.csv')
        df = pd.read_csv(csv_path)

        # Select relevant features for expense prediction
        features = ['Year', 'Month', 'Property taxes', 'Family wages', 'Non-family wages',
                   'Electricity', 'Heating fuel', 'Fertilizer and lime', 'Pesticides',
                   'Commercial seed', 'Commercial feed', 'Repairs to buildings and fences',
                   'Telephone', 'Machinery repairs and other expenses']

        X = df[features]
        y = df['Total_Weekly_Expenses']

        # Simple linear regression for now
        from sklearn.linear_model import LinearRegression
        from sklearn.model_selection import train_test_split

        X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)

        model = LinearRegression()
        model.fit(X_train, y_train)

        # Save model and features
        MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models')
        os.makedirs(MODEL_DIR, exist_ok=True)

        joblib.dump(model, os.path.join(MODEL_DIR, 'expense_model.pkl'))
        joblib.dump(features, os.path.join(MODEL_DIR, 'feature_names.pkl'))
        joblib.dump({'trained_at': datetime.now().isoformat()}, os.path.join(MODEL_DIR, 'model_metadata.pkl'))

        print("Expense prediction model trained successfully")
        return True

    except Exception as e:
        print(f"Error training expense model: {e}")
        return False

def train_efficiency_prediction_model():
    """Train efficiency prediction model using processing data"""
    try:
        # For now, create a simple mock model since we don't have enough processing data
        # In a real scenario, you'd train on actual processing efficiency data

        from sklearn.linear_model import LinearRegression
        import numpy as np

        # Mock training data
        X = np.array([[100, 1], [200, 1], [150, 2], [300, 2]])  # input_quantity, type_encoded
        y = np.array([85, 88, 82, 90])  # efficiency percentages

        model = LinearRegression()
        model.fit(X, y)

        # Save model
        MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models')
        os.makedirs(MODEL_DIR, exist_ok=True)

        joblib.dump(model, os.path.join(MODEL_DIR, 'efficiency_model.pkl'))

        print("Efficiency prediction model trained successfully")
        return True

    except Exception as e:
        print(f"Error training efficiency model: {e}")
        return False

# Legacy prediction endpoint (keep for backward compatibility)

@app.route('/api/predict', methods=['POST'])
@firebase_auth_required
def predict_expenses_legacy():
    """Predict expenses using ML model (legacy endpoint)"""
    if not model:
        return jsonify({
            'success': False,
            'error': 'ML model not loaded'
        }), 500

    try:
        data = request.get_json()

        # Use the provided features or build from user data
        if 'features' in data:
            prediction_features = data['features']
        else:
            # Build features from user's historical data
            expenses = Expense.query.filter_by(user_id=request.user_id).all()
            revenues = Revenue.query.filter_by(user_id=request.user_id).all()
            livestock = Livestock.query.filter_by(user_id=request.user_id).all()

            # Simple feature engineering
            total_expenses = sum(e.amount for e in expenses)
            total_revenues = sum(r.amount for r in revenues)
            livestock_count = sum(l.quantity for l in livestock)

            prediction_features = {
                'total_expenses': total_expenses,
                'total_revenues': total_revenues,
                'livestock_count': livestock_count,
                'expense_count': len(expenses),
                'revenue_count': len(revenues)
            }

        # Create DataFrame and predict
        X = pd.DataFrame([prediction_features])
        prediction = model.predict(X)[0]

        return jsonify({
            'success': True,
            'prediction': {
                'value': round(float(prediction), 2),
                'currency': 'USD'
            }
        }), 200

    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

# Health check endpoint

@app.route('/api/health', methods=['GET'])
def health():
    """Health check"""
    return jsonify({
        'status': 'healthy',
        'database': 'connected' if db.engine else 'disconnected',
        'ml_model': 'loaded' if model else 'not loaded',
        'firebase': 'initialized' if firebase_admin._apps else 'not initialized',
        'timestamp': datetime.now().isoformat()
    }), 200

# Weekly expenses endpoint

@app.route('/api/weekly-expenses', methods=['GET'])
def get_weekly_expenses():
    """Get weekly expenses data from CSV"""
    try:
        # Load the CSV file
        csv_path = os.path.join(os.path.dirname(__file__), 'weekly_expenses.csv')
        df = pd.read_csv(csv_path)
        # Convert to list of dicts
        data = df.to_dict('records')
        return jsonify({
            'success': True,
            'data': data,
            'total_records': len(data)
        }), 200
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

if __name__ == '__main__':
    with app.app_context():
        db.create_all()
    app.run(host='0.0.0.0', port=5001, debug=True)
