import React, { useState, useEffect } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, BarChart, Bar, PieChart, Pie, Cell } from 'recharts';
import { DollarSign, Users, Clock, TrendingUp, AlertCircle, LogOut, Eye, EyeOff } from 'lucide-react';
import io from 'socket.io-client';

const OwnerDashboard = () => {
  const [socket, setSocket] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [token, setToken] = useState(localStorage.getItem('ownerToken'));
  const [loginForm, setLoginForm] = useState({ username: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [sessionActive, setSessionActive] = useState(false);
  const [adminOnline, setAdminOnline] = useState(false);
  const [clubName, setClubName] = useState('');
  const [dashboardData, setDashboardData] = useState({
    session: null,
    stats: {
      total_frames: 0,
      total_revenue: 0,
      collected_revenue: 0,
      avg_duration: 0
    }
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const API_BASE = 'http://localhost:3001';

  // Initialize socket connection when authenticated
  useEffect(() => {
    if (isAuthenticated && sessionActive && adminOnline) {
      const newSocket = io(API_BASE);
      setSocket(newSocket);

      newSocket.on('connect', () => {
        console.log('Connected to server');
      });

      newSocket.on('session-ended', () => {
        setSessionActive(false);
        setAdminOnline(false);
      });

      newSocket.on('admin-status', (status) => {
        setAdminOnline(status.online);
      });

      newSocket.on('table-updated', () => {
        // Refresh dashboard data when tables update
        fetchDashboardData();
      });

      return () => {
        newSocket.disconnect();
      };
    }
  }, [isAuthenticated, sessionActive, adminOnline]);

  // Check authentication on mount
  useEffect(() => {
    if (token) {
      validateToken();
    }
  }, [token]);

  const validateToken = async () => {
    try {
      const response = await fetch(`${API_BASE}/api/owner/dashboard`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        setIsAuthenticated(true);
        setSessionActive(true);
        setAdminOnline(true);
        setClubName(data.clubName || 'Snooker Club');
        setDashboardData(data);
      } else {
        localStorage.removeItem('ownerToken');
        setToken(null);
        setIsAuthenticated(false);
      }
    } catch (error) {
      console.error('Token validation failed:', error);
      localStorage.removeItem('ownerToken');
      setToken(null);
      setIsAuthenticated(false);
    }
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const response = await fetch(`${API_BASE}/api/owner/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginForm)
      });

      if (response.ok) {
        const data = await response.json();
        setToken(data.token);
        localStorage.setItem('ownerToken', data.token);
        setIsAuthenticated(true);
        setClubName(data.clubName);
        await fetchDashboardData();
      } else {
        const errorData = await response.json();
        setError(errorData.error || 'Login failed');
      }
    } catch (error) {
      setError('Connection error. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('ownerToken');
    setToken(null);
    setIsAuthenticated(false);
    setLoginForm({ username: '', password: '' });
    if (socket) {
      socket.disconnect();
    }
  };

  const fetchDashboardData = async () => {
    try {
      const response = await fetch(`${API_BASE}/api/owner/dashboard`, {
        headers: {
          'Authorization': `Bearer ${token}`
        }
      });

      if (response.ok) {
        const data = await response.json();
        setDashboardData(data);
        setSessionActive(true);
        setAdminOnline(true);
      } else if (response.status === 503) {
        setSessionActive(false);
        setAdminOnline(false);
      }
    } catch (error) {
      console.error('Error fetching dashboard data:', error);
    }
  };

  // Sample data for charts (in real app, this would come from API)
  const revenueData = [
    { time: '9:00', revenue: 0 },
    { time: '10:00', revenue: 150 },
    { time: '11:00', revenue: 300 },
    { time: '12:00', revenue: 450 },
    { time: '13:00', revenue: 600 },
    { time: '14:00', revenue: 800 },
    { time: '15:00', revenue: 950 },
    { time: '16:00', revenue: 1200 },
  ];

  const tableUsageData = [
    { table: 'Table 1', hours: 4.5 },
    { table: 'Table 2', hours: 3.2 },
    { table: 'Table 3', hours: 5.1 },
    { table: 'Table 4', hours: 2.8 },
    { table: 'Table 5', hours: 4.7 },
    { table: 'Table 6', hours: 3.9 },
    { table: 'Table 7', hours: 4.2 },
    { table: 'Table 8', hours: 3.5 },
  ];

  const paymentStatusData = [
    { name: 'Collected', value: dashboardData.stats.collected_revenue, color: '#10B981' },
    { name: 'Pending', value: dashboardData.stats.total_revenue - dashboardData.stats.collected_revenue, color: '#F59E0B' }
  ];

  // Login Form
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-lg shadow-xl max-w-md w-full">
          <div className="p-8">
            <div className="text-center mb-8">
              <h1 className="text-3xl font-bold text-gray-800">Owner Dashboard</h1>
              <p className="text-gray-600 mt-2">Access your club analytics</p>
            </div>

            {error && (
              <div className="mb-4 p-3 bg-red-100 border border-red-400 text-red-700 rounded">
                {error}
              </div>
            )}

            <form onSubmit={handleLogin} className="space-y-6">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Username
                </label>
                <input
                  type="text"
                  value={loginForm.username}
                  onChange={(e) => setLoginForm(prev => ({...prev, username: e.target.value}))}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                  placeholder="Enter username"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    value={loginForm.password}
                    onChange={(e) => setLoginForm(prev => ({...prev, password: e.target.value}))}
                    className="w-full px-3 py-2 pr-10 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    placeholder="Enter password"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center"
                  >
                    {showPassword ? (
                      <EyeOff className="h-5 w-5 text-gray-400" />
                    ) : (
                      <Eye className="h-5 w-5 text-gray-400" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-medium py-2 px-4 rounded-lg transition-colors disabled:opacity-50"
              >
                {loading ? 'Logging in...' : 'Login'}
              </button>
            </form>

            <div className="mt-6 text-center text-sm text-gray-500">
              <p>Contact administrator for login credentials</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Offline/Inactive State
  if (!sessionActive || !adminOnline) {
    return (
      <div className="min-h-screen bg-gray-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-lg shadow-lg p-8 text-center max-w-md w-full">
          <AlertCircle className="w-16 h-16 text-yellow-500 mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-gray-800 mb-2">Club Offline</h2>
          <p className="text-gray-600 mb-6">
            {!sessionActive 
              ? "The club session is not active. Dashboard will be available when the session starts."
              : "The admin system is offline. Dashboard is temporarily unavailable."
            }
          </p>
          <button
            onClick={handleLogout}
            className="bg-gray-600 hover:bg-gray-700 text-white px-4 py-2 rounded-lg transition-colors"
          >
            Logout
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-100">
      {/* Header */}
      <div className="bg-white shadow-sm border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center py-4">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">{clubName} - Owner Dashboard</h1>
              <p className="text-sm text-gray-600">
                Session: {new Date(dashboardData.session?.started_at).toLocaleDateString()}
              </p>
            </div>
            <div className="flex items-center space-x-4">
              <div className="flex items-center text-green-600">
                <div className="w-2 h-2 bg-green-500 rounded-full mr-2"></div>
                <span className="text-sm font-medium">Live</span>
              </div>
              <button
                onClick={handleLogout}
                className="flex items-center text-gray-600 hover:text-gray-900 transition-colors"
              >
                <LogOut className="w-5 h-5 mr-1" />
                <span className="text-sm">Logout</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Key Metrics */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
          <div className="bg-white rounded-lg shadow-md p-6">
            <div className="flex items-center">
              <div className="p-2 bg-green-100 rounded-lg">
                <DollarSign className="w-8 h-8 text-green-600" />
              </div>
              <div className="ml-4">
                <h3 className="text-sm font-medium text-gray-500">Total Revenue</h3>
                <p className="text-2xl font-bold text-gray-900">
                  ${dashboardData.stats.total_revenue || '0.00'}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-lg shadow-md p-6">
            <div className="flex items-center">
              <div className="p-2 bg-blue-100 rounded-lg">
                <Users className="w-8 h-8 text-blue-600" />
              </div>
              <div className="ml-4">
                <h3 className="text-sm font-medium text-gray-500">Total Frames</h3>
                <p className="text-2xl font-bold text-gray-900">
                  {dashboardData.stats.total_frames || 0}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-lg shadow-md p-6">
            <div className="flex items-center">
              <div className="p-2 bg-purple-100 rounded-lg">
                <Clock className="w-8 h-8 text-purple-600" />
              </div>
              <div className="ml-4">
                <h3 className="text-sm font-medium text-gray-500">Avg Duration</h3>
                <p className="text-2xl font-bold text-gray-900">
                  {Math.round(dashboardData.stats.avg_duration || 0)}m
                </p>
              </div>
            </div>
          </div>

          <div className="bg-white rounded-lg shadow-md p-6">
            <div className="flex items-center">
              <div className="p-2 bg-yellow-100 rounded-lg">
                <TrendingUp className="w-8 h-8 text-yellow-600" />
              </div>
              <div className="ml-4">
                <h3 className="text-sm font-medium text-gray-500">Collection Rate</h3>
                <p className="text-2xl font-bold text-gray-900">
                  {dashboardData.stats.total_revenue > 0 
                    ? Math.round((dashboardData.stats.collected_revenue / dashboardData.stats.total_revenue) * 100)
                    : 0}%
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Charts Row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
          {/* Revenue Timeline */}
          <div className="bg-white rounded-lg shadow-md p-6">
            <h3 className="text-lg font-semibold text-gray-800 mb-4">Revenue Timeline</h3>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={revenueData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="time" />
                <YAxis />
                <Tooltip formatter={(value) => [`${value}`, 'Revenue']} />
                <Line 
                  type="monotone" 
                  dataKey="revenue" 
                  stroke="#3B82F6" 
                  strokeWidth={2}
                  dot={{ fill: '#3B82F6', strokeWidth: 2, r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Table Usage */}
          <div className="bg-white rounded-lg shadow-md p-6">
            <h3 className="text-lg font-semibold text-gray-800 mb-4">Table Usage (Hours)</h3>
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={tableUsageData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="table" />
                <YAxis />
                <Tooltip formatter={(value) => [`${value}h`, 'Usage']} />
                <Bar dataKey="hours" fill="#10B981" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Payment Status and Quick Stats */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Payment Status Pie Chart */}
          <div className="bg-white rounded-lg shadow-md p-6">
            <h3 className="text-lg font-semibold text-gray-800 mb-4">Payment Status</h3>
            <ResponsiveContainer width="100%" height={250}>
              <PieChart>
                <Pie
                  data={paymentStatusData}
                  cx="50%"
                  cy="50%"
                  innerRadius={40}
                  outerRadius={80}
                  paddingAngle={5}
                  dataKey="value"
                >
                  {paymentStatusData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(value) => [`${value}`, '']} />
              </PieChart>
            </ResponsiveContainer>
            <div className="flex justify-center space-x-4 mt-4">
              {paymentStatusData.map((entry, index) => (
                <div key={index} className="flex items-center">
                  <div 
                    className="w-3 h-3 rounded-full mr-2" 
                    style={{ backgroundColor: entry.color }}
                  ></div>
                  <span className="text-sm text-gray-600">{entry.name}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Quick Actions */}
          <div className="bg-white rounded-lg shadow-md p-6">
            <h3 className="text-lg font-semibold text-gray-800 mb-4">Quick Actions</h3>
            <div className="space-y-3">
              <button className="w-full text-left p-3 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors">
                <div className="font-medium text-blue-800">Export Daily Report</div>
                <div className="text-sm text-blue-600">Download today's data</div>
              </button>
              <button className="w-full text-left p-3 bg-green-50 hover:bg-green-100 rounded-lg transition-colors">
                <div className="font-medium text-green-800">View Detailed Analytics</div>
                <div className="text-sm text-green-600">Advanced reporting</div>
              </button>
              <button className="w-full text-left p-3 bg-purple-50 hover:bg-purple-100 rounded-lg transition-colors">
                <div className="font-medium text-purple-800">Customer Insights</div>
                <div className="text-sm text-purple-600">Behavior analysis</div>
              </button>
            </div>
          </div>

          {/* Recent Activity */}
          <div className="bg-white rounded-lg shadow-md p-6">
            <h3 className="text-lg font-semibold text-gray-800 mb-4">Recent Activity</h3>
            <div className="space-y-3">
              <div className="flex items-center justify-between p-2 bg-gray-50 rounded">
                <div>
                  <div className="text-sm font-medium">Table 3 - Frame Ended</div>
                  <div className="text-xs text-gray-500">45 min - $75.00</div>
                </div>
                <div className="text-xs text-gray-400">2m ago</div>
              </div>
              <div className="flex items-center justify-between p-2 bg-gray-50 rounded">
                <div>
                  <div className="text-sm font-medium">Table 7 - Frame Started</div>
                  <div className="text-xs text-gray-500">Customer: Ahmed</div>
                </div>
                <div className="text-xs text-gray-400">5m ago</div>
              </div>
              <div className="flex items-center justify-between p-2 bg-gray-50 rounded">
                <div>
                  <div className="text-sm font-medium">Payment Received</div>
                  <div className="text-xs text-gray-500">Table 1 - $60.00</div>
                </div>
                <div className="text-xs text-gray-400">8m ago</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default OwnerDashboard;