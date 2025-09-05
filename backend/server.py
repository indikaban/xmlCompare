from fastapi import FastAPI, APIRouter, HTTPException, Depends, UploadFile, File
from fastapi.responses import StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional, Dict, Any
import uuid
from datetime import datetime, timedelta
import boto3
from botocore.exceptions import ClientError, NoCredentialsError
import xml.etree.ElementTree as ET
from xml.dom import minidom
import difflib
import io
import asyncio
from concurrent.futures import ThreadPoolExecutor

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create the main app without a prefix
app = FastAPI(title="XML Comparison Tool", description="Compare XML files from S3 and uploads")

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Global executor for async operations
executor = ThreadPoolExecutor(max_workers=4)

# In-memory credential storage (use Redis in production)
credential_store = {}

# AWS S3 Service Class
class S3Service:
    def __init__(self, access_key: str, secret_key: str, region: str = 'us-east-1'):
        try:
            self.client = boto3.client(
                's3',
                aws_access_key_id=access_key,
                aws_secret_access_key=secret_key,
                region_name=region
            )
            self.region = region
            self._validate_credentials()
        except Exception as e:
            logging.error(f"Failed to initialize S3 client: {str(e)}")
            raise

    def _validate_credentials(self):
        try:
            self.client.list_buckets()
        except ClientError as e:
            error_code = e.response['Error']['Code'] 
            if error_code == 'InvalidAccessKeyId':
                raise ValueError("Invalid AWS Access Key ID")
            elif error_code == 'SignatureDoesNotMatch':
                raise ValueError("Invalid AWS Secret Access Key")
            else:
                raise ValueError(f"AWS credential validation failed: {error_code}")
        except NoCredentialsError:
            raise ValueError("AWS credentials not provided")

# XML Comparison Service
class XMLComparisonService:
    @staticmethod
    def normalize_xml(xml_content: str) -> str:
        """Normalize XML content for comparison"""
        try:
            root = ET.fromstring(xml_content)
            return ET.tostring(root, encoding='unicode', method='xml')
        except ET.ParseError as e:
            raise ValueError(f"Invalid XML content: {str(e)}")
    
    @staticmethod
    def format_xml(xml_content: str) -> str:
        """Format XML content for better readability"""
        try:
            root = ET.fromstring(xml_content)
            rough_string = ET.tostring(root, encoding='unicode')
            reparsed = minidom.parseString(rough_string)
            return reparsed.toprettyxml(indent="  ")
        except Exception:
            return xml_content
    
    @staticmethod
    def compare_xml_files(xml1_content: str, xml2_content: str) -> Dict[str, Any]:
        """Compare two XML files and return detailed differences"""
        try:
            # Normalize and format both XML contents
            xml1_normalized = XMLComparisonService.normalize_xml(xml1_content)
            xml2_normalized = XMLComparisonService.normalize_xml(xml2_content)
            
            xml1_formatted = XMLComparisonService.format_xml(xml1_content)
            xml2_formatted = XMLComparisonService.format_xml(xml2_content)
            
            # Check if files are identical
            are_identical = xml1_normalized == xml2_normalized
            
            # Generate diff
            diff_lines = list(difflib.unified_diff(
                xml1_formatted.splitlines(keepends=True),
                xml2_formatted.splitlines(keepends=True),
                fromfile='S3 XML File',
                tofile='Uploaded XML File',
                lineterm=''
            ))
            
            # Count differences
            additions = sum(1 for line in diff_lines if line.startswith('+') and not line.startswith('+++'))
            deletions = sum(1 for line in diff_lines if line.startswith('-') and not line.startswith('---'))
            
            return {
                'are_identical': are_identical,
                'diff_html': ''.join(diff_lines),
                'additions': additions,
                'deletions': deletions,
                'total_changes': additions + deletions,
                'xml1_formatted': xml1_formatted,
                'xml2_formatted': xml2_formatted
            }
            
        except Exception as e:
            raise ValueError(f"Error comparing XML files: {str(e)}")

# Pydantic Models
class CredentialsRequest(BaseModel):
    access_key_id: str
    secret_access_key: str
    region: str = "us-east-1"
    bucket_name: str

class CredentialsResponse(BaseModel):
    session_id: str
    expires_at: datetime
    valid: bool
    message: str

class S3Object(BaseModel):
    key: str
    size: int
    last_modified: datetime
    storage_class: str

class BucketContentsResponse(BaseModel):
    objects: List[S3Object]
    truncated: bool
    next_marker: Optional[str] = None

class ComparisonResult(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    session_id: str
    s3_file_key: str
    uploaded_file_name: str
    are_identical: bool
    total_changes: int
    additions: int
    deletions: int
    diff_html: str
    timestamp: datetime = Field(default_factory=datetime.utcnow)

class ComparisonResponse(BaseModel):
    result: ComparisonResult
    xml1_formatted: str
    xml2_formatted: str

# Dependency to get S3 service from session
def get_s3_service(session_id: str) -> S3Service:
    if session_id not in credential_store:
        raise HTTPException(status_code=401, detail="Invalid session ID")
    
    session_data = credential_store[session_id]
    
    # Check session expiration
    if datetime.utcnow() > session_data['expires_at']:
        del credential_store[session_id]
        raise HTTPException(status_code=401, detail="Session expired")
    
    return session_data['s3_service']

# Helper function to handle S3 errors
def handle_s3_error(e: ClientError, operation: str):
    error_code = e.response['Error']['Code']
    error_message = e.response['Error']['Message']
    
    logging.error(f"S3 {operation} failed: {error_code} - {error_message}")
    
    error_mappings = {
        'NoSuchBucket': 'The specified bucket does not exist',
        'NoSuchKey': 'The specified file does not exist',
        'AccessDenied': 'Access denied - check your permissions',
        'InvalidAccessKeyId': 'Invalid AWS access key ID',
        'SignatureDoesNotMatch': 'Invalid AWS secret access key',
        'TokenRefreshRequired': 'AWS credentials have expired',
        'SlowDown': 'Request rate exceeded - please retry later'
    }
    
    user_message = error_mappings.get(error_code, f'AWS S3 error: {error_code}')
    status_code = 403 if error_code == 'AccessDenied' else (404 if error_code in ['NoSuchBucket', 'NoSuchKey'] else 500)
    
    raise HTTPException(status_code=status_code, detail=user_message)

# API Routes
@api_router.post("/credentials/validate", response_model=CredentialsResponse)
async def validate_credentials(credentials: CredentialsRequest):
    """Validate AWS credentials and create temporary session"""
    try:
        # Create temporary S3 service for validation
        s3_service = S3Service(
            access_key=credentials.access_key_id,
            secret_key=credentials.secret_access_key,
            region=credentials.region
        )
        
        # Test bucket access
        try:
            s3_service.client.head_bucket(Bucket=credentials.bucket_name)
        except ClientError as e:
            if e.response['Error']['Code'] == 'NoSuchBucket':
                raise ValueError(f"Bucket '{credentials.bucket_name}' does not exist")
            elif e.response['Error']['Code'] == 'AccessDenied':
                raise ValueError(f"Access denied to bucket '{credentials.bucket_name}'")
            else:
                raise ValueError(f"Error accessing bucket: {e.response['Error']['Code']}")
        
        # Generate session ID and store credentials temporarily
        session_id = str(uuid.uuid4())
        expires_at = datetime.utcnow() + timedelta(hours=2)
        
        credential_store[session_id] = {
            'credentials': credentials,
            'expires_at': expires_at,
            's3_service': s3_service,
            'bucket_name': credentials.bucket_name
        }
        
        return CredentialsResponse(
            session_id=session_id,
            expires_at=expires_at,
            valid=True,
            message="Credentials validated successfully"
        )
        
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logging.error(f"Credential validation error: {str(e)}")
        raise HTTPException(status_code=500, detail="Internal server error")

@api_router.get("/session/{session_id}/xml-files")
async def list_xml_files(session_id: str):
    """List XML files in the configured S3 bucket"""
    try:
        if session_id not in credential_store:
            raise HTTPException(status_code=401, detail="Invalid session ID")
        
        session_data = credential_store[session_id]
        if datetime.utcnow() > session_data['expires_at']:
            del credential_store[session_id]
            raise HTTPException(status_code=401, detail="Session expired")
        
        s3_service = session_data['s3_service']
        bucket_name = session_data['bucket_name']
        
        # List objects in bucket
        response = s3_service.client.list_objects_v2(Bucket=bucket_name)
        
        xml_files = []
        for obj in response.get('Contents', []):
            key = obj['Key']
            # Filter for XML files
            if key.lower().endswith(('.xml', '.xsd', '.xsl')):
                xml_files.append(S3Object(
                    key=key,
                    size=obj['Size'],
                    last_modified=obj['LastModified'],
                    storage_class=obj.get('StorageClass', 'STANDARD')
                ))
        
        return {"xml_files": xml_files}
        
    except HTTPException:
        raise
    except ClientError as e:
        handle_s3_error(e, "list XML files")
    except Exception as e:
        logging.error(f"Error listing XML files: {str(e)}")
        raise HTTPException(status_code=500, detail="Internal server error")

@api_router.get("/session/{session_id}/download/{file_key:path}")
async def download_s3_file(session_id: str, file_key: str):
    """Download XML file content from S3"""
    try:
        if session_id not in credential_store:
            raise HTTPException(status_code=401, detail="Invalid session ID")
        
        session_data = credential_store[session_id]
        if datetime.utcnow() > session_data['expires_at']:
            del credential_store[session_id]
            raise HTTPException(status_code=401, detail="Session expired")
        
        s3_service = session_data['s3_service']
        bucket_name = session_data['bucket_name']
        
        # Get object from S3
        obj = s3_service.client.get_object(Bucket=bucket_name, Key=file_key)
        content = obj['Body'].read().decode('utf-8')
        
        return {"content": content, "key": file_key}
        
    except HTTPException:
        raise
    except ClientError as e:
        handle_s3_error(e, "download file")
    except Exception as e:
        logging.error(f"Error downloading file: {str(e)}")
        raise HTTPException(status_code=500, detail="Internal server error")

@api_router.post("/session/{session_id}/compare")
async def compare_xml_files(
    session_id: str,
    s3_file_key: str,
    uploaded_file: UploadFile = File(...)
):
    """Compare S3 XML file with uploaded XML file"""
    try:
        if session_id not in credential_store:
            raise HTTPException(status_code=401, detail="Invalid session ID")
        
        session_data = credential_store[session_id]
        if datetime.utcnow() > session_data['expires_at']:
            del credential_store[session_id]
            raise HTTPException(status_code=401, detail="Session expired")
        
        # Validate uploaded file is XML
        if not uploaded_file.filename.lower().endswith(('.xml', '.xsd', '.xsl')):
            raise HTTPException(status_code=400, detail="Uploaded file must be an XML file")
        
        s3_service = session_data['s3_service']
        bucket_name = session_data['bucket_name']
        
        # Download S3 file content
        try:
            s3_obj = s3_service.client.get_object(Bucket=bucket_name, Key=s3_file_key)
            s3_content = s3_obj['Body'].read().decode('utf-8')
        except ClientError as e:
            handle_s3_error(e, "download S3 file")
        
        # Read uploaded file content
        uploaded_content = (await uploaded_file.read()).decode('utf-8')
        
        # Compare XML files
        def run_comparison():
            return XMLComparisonService.compare_xml_files(s3_content, uploaded_content)
        
        # Run comparison in thread pool to avoid blocking
        loop = asyncio.get_event_loop()
        comparison_result = await loop.run_in_executor(executor, run_comparison)
        
        # Create comparison record
        result = ComparisonResult(
            session_id=session_id,
            s3_file_key=s3_file_key,
            uploaded_file_name=uploaded_file.filename,
            are_identical=comparison_result['are_identical'],
            total_changes=comparison_result['total_changes'],
            additions=comparison_result['additions'],
            deletions=comparison_result['deletions'],
            diff_html=comparison_result['diff_html']
        )
        
        # Store comparison result in MongoDB
        await db.comparisons.insert_one(result.dict())
        
        return ComparisonResponse(
            result=result,
            xml1_formatted=comparison_result['xml1_formatted'],
            xml2_formatted=comparison_result['xml2_formatted']
        )
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error during XML comparison: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Comparison failed: {str(e)}")

@api_router.get("/session/{session_id}/comparisons")
async def get_comparison_history(session_id: str):
    """Get comparison history for a session"""
    try:
        if session_id not in credential_store:
            raise HTTPException(status_code=401, detail="Invalid session ID")
        
        comparisons = await db.comparisons.find(
            {"session_id": session_id}
        ).sort("timestamp", -1).to_list(100)
        
        return {"comparisons": [ComparisonResult(**comp) for comp in comparisons]}
        
    except HTTPException:
        raise
    except Exception as e:
        logging.error(f"Error retrieving comparison history: {str(e)}")
        raise HTTPException(status_code=500, detail="Internal server error")

# Health check endpoint
@api_router.get("/health")
async def health_check():
    return {"status": "healthy", "timestamp": datetime.utcnow()}

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
    executor.shutdown(wait=True)