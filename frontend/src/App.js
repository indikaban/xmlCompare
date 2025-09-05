import React, { useState, useEffect } from 'react';
import './App.css';
import axios from 'axios';

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

// AWS Credentials Form Component
const CredentialsForm = ({ onCredentialsValid }) => {
  const [credentials, setCredentials] = useState({
    access_key_id: '',
    secret_access_key: '',
    region: 'us-east-1',
    bucket_name: ''
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const response = await axios.post(`${API}/credentials/validate`, credentials);
      if (response.data.valid) {
        onCredentialsValid(response.data.session_id);
      }
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to validate credentials');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl p-8 w-full max-w-md">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">XML Comparison Tool</h1>
          <p className="text-gray-600">Enter your AWS credentials to get started</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Access Key ID
            </label>
            <input
              type="text"
              required
              value={credentials.access_key_id}
              onChange={(e) => setCredentials({...credentials, access_key_id: e.target.value})}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              placeholder="AKIA..."
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Secret Access Key
            </label>
            <input
              type="password"
              required
              value={credentials.secret_access_key}
              onChange={(e) => setCredentials({...credentials, secret_access_key: e.target.value})}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              placeholder="Enter secret key"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              AWS Region
            </label>
            <select
              value={credentials.region}
              onChange={(e) => setCredentials({...credentials, region: e.target.value})}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            >
              <option value="us-east-1">US East (N. Virginia)</option>
              <option value="us-west-2">US West (Oregon)</option>
              <option value="eu-west-1">Europe (Ireland)</option>
              <option value="ap-south-1">Asia Pacific (Mumbai)</option>
              <option value="ap-southeast-1">Asia Pacific (Singapore)</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              S3 Bucket Name
            </label>
            <input
              type="text"
              required
              value={credentials.bucket_name}
              onChange={(e) => setCredentials({...credentials, bucket_name: e.target.value})}
              className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              placeholder="my-xml-bucket"
            />
          </div>

          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700 text-sm">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-600 text-white py-3 px-4 rounded-lg font-medium hover:bg-blue-700 focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {loading ? (
              <div className="flex items-center justify-center">
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                Validating...
              </div>
            ) : (
              'Connect to AWS'
            )}
          </button>
        </form>
      </div>
    </div>
  );
};

// File Selection Component
const FileSelector = ({ sessionId, onFilesSelected }) => {
  const [xmlFiles, setXmlFiles] = useState([]);
  const [selectedS3File, setSelectedS3File] = useState('');
  const [selectedUploadFile, setSelectedUploadFile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    loadXmlFiles();
  }, [sessionId]);

  const loadXmlFiles = async () => {
    try {
      const response = await axios.get(`${API}/session/${sessionId}/xml-files`);
      setXmlFiles(response.data.xml_files);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to load XML files');
    } finally {
      setLoading(false);
    }
  };

  const handleCompare = () => {
    if (selectedS3File && selectedUploadFile) {
      onFilesSelected(selectedS3File, selectedUploadFile);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <div className="flex items-center justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mr-3"></div>
            <span className="text-lg text-gray-700">Loading XML files...</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-4">
      <div className="max-w-4xl mx-auto">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <h1 className="text-3xl font-bold text-gray-900 mb-8 text-center">Select Files to Compare</h1>
          
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-red-700 text-sm mb-6">
              {error}
            </div>
          )}

          <div className="grid md:grid-cols-2 gap-8">
            {/* S3 Files Selection */}
            <div className="space-y-4">
              <h2 className="text-xl font-semibold text-gray-800 mb-4">
                📁 Select S3 XML File
              </h2>
              
              {xmlFiles.length === 0 ? (
                <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 text-yellow-700">
                  No XML files found in the S3 bucket.
                </div>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {xmlFiles.map((file) => (
                    <div
                      key={file.key}
                      className={`p-4 border rounded-lg cursor-pointer transition-all ${
                        selectedS3File === file.key
                          ? 'border-blue-500 bg-blue-50 ring-2 ring-blue-200'
                          : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                      }`}
                      onClick={() => setSelectedS3File(file.key)}
                    >
                      <div className="font-medium text-gray-900 truncate">{file.key}</div>
                      <div className="text-sm text-gray-500 mt-1">
                        {(file.size / 1024).toFixed(1)} KB • {new Date(file.last_modified).toLocaleDateString()}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* File Upload */}
            <div className="space-y-4">
              <h2 className="text-xl font-semibold text-gray-800 mb-4">
                📤 Upload Expected XML File
              </h2>
              
              <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center hover:border-gray-400 transition-colors">
                <input
                  type="file"
                  accept=".xml,.xsd,.xsl"
                  onChange={(e) => setSelectedUploadFile(e.target.files[0])}
                  className="hidden"
                  id="file-upload"
                />
                <label htmlFor="file-upload" className="cursor-pointer">
                  <div className="text-4xl mb-4">📄</div>
                  <p className="text-lg font-medium text-gray-700 mb-2">
                    Click to upload XML file
                  </p>
                  <p className="text-sm text-gray-500">
                    Supports .xml, .xsd, .xsl files
                  </p>
                </label>
              </div>

              {selectedUploadFile && (
                <div className="bg-green-50 border border-green-200 rounded-lg p-4">
                  <div className="text-green-800 font-medium">✅ {selectedUploadFile.name}</div>
                  <div className="text-green-600 text-sm">
                    {(selectedUploadFile.size / 1024).toFixed(1)} KB
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Compare Button */}
          <div className="mt-8 text-center">
            <button
              onClick={handleCompare}
              disabled={!selectedS3File || !selectedUploadFile}
              className="px-8 py-3 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              🔍 Compare XML Files
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// Comparison Results Component
const ComparisonResults = ({ sessionId, s3FileKey, uploadFile, onBack }) => {
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    compareFiles();
  }, [s3FileKey, uploadFile]);

  const compareFiles = async () => {
    try {
      const formData = new FormData();
      formData.append('s3_file_key', s3FileKey);
      formData.append('uploaded_file', uploadFile);

      const response = await axios.post(
        `${API}/session/${sessionId}/compare?s3_file_key=${encodeURIComponent(s3FileKey)}`,
        formData,
        {
          headers: {
            'Content-Type': 'multipart/form-data',
          },
        }
      );

      setResults(response.data);
    } catch (err) {
      setError(err.response?.data?.detail || 'Failed to compare files');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <div className="flex items-center justify-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mr-3"></div>
            <span className="text-lg text-gray-700">Comparing XML files...</span>
          </div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl p-8 max-w-md w-full text-center">
          <div className="text-red-500 text-4xl mb-4">❌</div>
          <h2 className="text-xl font-semibold text-gray-900 mb-4">Comparison Failed</h2>
          <p className="text-gray-600 mb-6">{error}</p>
          <button
            onClick={onBack}
            className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
          >
            Go Back
          </button>
        </div>
      </div>
    );
  }

  const { result, xml1_formatted, xml2_formatted } = results;

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 p-4">
      <div className="max-w-7xl mx-auto">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          {/* Header */}
          <div className="flex items-center justify-between mb-8">
            <h1 className="text-3xl font-bold text-gray-900">Comparison Results</h1>
            <button
              onClick={onBack}
              className="px-4 py-2 bg-gray-600 text-white rounded-lg hover:bg-gray-700 transition-colors"
            >
              ← Back to Selection
            </button>
          </div>

          {/* Summary */}
          <div className="grid md:grid-cols-4 gap-4 mb-8">
            <div className={`p-4 rounded-lg text-center ${
              result.are_identical ? 'bg-green-50 border border-green-200' : 'bg-red-50 border border-red-200'
            }`}>
              <div className="text-2xl mb-2">
                {result.are_identical ? '✅' : '❌'}
              </div>
              <div className="font-semibold">
                {result.are_identical ? 'Identical' : 'Different'}
              </div>
            </div>

            <div className="bg-blue-50 border border-blue-200 p-4 rounded-lg text-center">
              <div className="text-2xl text-blue-600 font-bold">{result.total_changes}</div>
              <div className="text-sm text-blue-700">Total Changes</div>
            </div>

            <div className="bg-green-50 border border-green-200 p-4 rounded-lg text-center">
              <div className="text-2xl text-green-600 font-bold">+{result.additions}</div>
              <div className="text-sm text-green-700">Additions</div>
            </div>

            <div className="bg-red-50 border border-red-200 p-4 rounded-lg text-center">
              <div className="text-2xl text-red-600 font-bold">-{result.deletions}</div>
              <div className="text-sm text-red-700">Deletions</div>
            </div>
          </div>

          {/* File Details */}
          <div className="grid md:grid-cols-2 gap-4 mb-8">
            <div className="bg-gray-50 border border-gray-200 p-4 rounded-lg">
              <h3 className="font-semibold text-gray-900 mb-2">📁 S3 File</h3>
              <p className="text-sm text-gray-600 truncate">{result.s3_file_key}</p>
            </div>
            <div className="bg-gray-50 border border-gray-200 p-4 rounded-lg">
              <h3 className="font-semibold text-gray-900 mb-2">📤 Uploaded File</h3>
              <p className="text-sm text-gray-600 truncate">{result.uploaded_file_name}</p>
            </div>
          </div>

          {/* Diff Display */}
          {!result.are_identical && (
            <div className="mb-8">
              <h3 className="text-xl font-semibold text-gray-900 mb-4">📋 Differences</h3>
              <div className="bg-gray-900 text-gray-100 p-4 rounded-lg overflow-x-auto">
                <pre className="text-sm whitespace-pre-wrap">{result.diff_html}</pre>
              </div>
            </div>
          )}

          {/* Side-by-side comparison */}
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <h3 className="text-lg font-semibold text-gray-900 mb-4">S3 XML Content</h3>
              <div className="bg-gray-50 border border-gray-200 p-4 rounded-lg max-h-96 overflow-auto">
                <pre className="text-xs text-gray-700 whitespace-pre-wrap">{xml1_formatted}</pre>
              </div>
            </div>
            <div>
              <h3 className="text-lg font-semibold text-gray-900 mb-4">Uploaded XML Content</h3>
              <div className="bg-gray-50 border border-gray-200 p-4 rounded-lg max-h-96 overflow-auto">
                <pre className="text-xs text-gray-700 whitespace-pre-wrap">{xml2_formatted}</pre>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// Main App Component
function App() {
  const [sessionId, setSessionId] = useState(null);
  const [currentStep, setCurrentStep] = useState('credentials'); // 'credentials', 'files', 'results'
  const [selectedFiles, setSelectedFiles] = useState({ s3File: '', uploadFile: null });

  const handleCredentialsValid = (session) => {
    setSessionId(session);
    setCurrentStep('files');
  };

  const handleFilesSelected = (s3File, uploadFile) => {
    setSelectedFiles({ s3File, uploadFile });
    setCurrentStep('results');
  };

  const handleBackToFiles = () => {
    setCurrentStep('files');
    setSelectedFiles({ s3File: '', uploadFile: null });
  };

  const handleBackToCredentials = () => {
    setCurrentStep('credentials');
    setSessionId(null);
    setSelectedFiles({ s3File: '', uploadFile: null });
  };

  if (currentStep === 'credentials') {
    return <CredentialsForm onCredentialsValid={handleCredentialsValid} />;
  }

  if (currentStep === 'files') {
    return <FileSelector sessionId={sessionId} onFilesSelected={handleFilesSelected} />;
  }

  if (currentStep === 'results') {
    return (
      <ComparisonResults
        sessionId={sessionId}
        s3FileKey={selectedFiles.s3File}
        uploadFile={selectedFiles.uploadFile}
        onBack={handleBackToFiles}
      />
    );
  }

  return null;
}

export default App;