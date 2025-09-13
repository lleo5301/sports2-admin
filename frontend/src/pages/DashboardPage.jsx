import React from 'react'
import { useQuery } from 'react-query'
import { deploymentsAPI, serviceRequestsAPI, usersAPI } from '../services/api'
import LoadingSpinner from '../components/LoadingSpinner'

const DashboardPage = () => {
  const { data: deploymentStats, isLoading: loadingDeployments } = useQuery(
    'deployment-stats',
    deploymentsAPI.getStats
  )

  const { data: requestStats, isLoading: loadingRequests } = useQuery(
    'request-stats',
    serviceRequestsAPI.getStats
  )

  const { data: userStats, isLoading: loadingUsers } = useQuery(
    'user-stats',
    usersAPI.getStats
  )

  if (loadingDeployments || loadingRequests || loadingUsers) {
    return (
      <div className="flex justify-center items-center h-64">
        <LoadingSpinner size="lg" />
      </div>
    )
  }

  const stats = [
    {
      name: 'Total Deployments',
      value: deploymentStats?.data?.deployments?.total_deployments || 0,
      change: 'Active: ' + (deploymentStats?.data?.deployments?.active_deployments || 0),
      changeType: 'positive'
    },
    {
      name: 'Total Users',
      value: userStats?.data?.overview?.total_users || 0,
      change: 'Active: ' + (userStats?.data?.overview?.active_users || 0),
      changeType: 'positive'
    },
    {
      name: 'Open Requests',
      value: requestStats?.data?.overview?.open_requests || 0,
      change: 'Overdue: ' + (requestStats?.data?.overview?.overdue_requests || 0),
      changeType: requestStats?.data?.overview?.overdue_requests > 0 ? 'negative' : 'neutral'
    },
    {
      name: 'High Priority',
      value: requestStats?.data?.overview?.high_priority_open || 0,
      change: 'Urgent/Critical',
      changeType: requestStats?.data?.overview?.high_priority_open > 0 ? 'negative' : 'neutral'
    }
  ]

  return (
    <div>
      <h1 className="text-2xl font-semibold text-gray-900">Dashboard</h1>
      <p className="mt-2 text-sm text-gray-700">
        Welcome to Sports2 Admin Dashboard - Manage your deployments and service requests
      </p>

      {/* Stats Grid */}
      <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.name} className="card">
            <div className="card-body">
              <p className="text-sm font-medium text-gray-600">{stat.name}</p>
              <p className="mt-2 text-3xl font-semibold text-gray-900">{stat.value}</p>
              <p className={`mt-2 text-sm ${
                stat.changeType === 'positive' ? 'text-success-600' :
                stat.changeType === 'negative' ? 'text-error-600' :
                'text-gray-600'
              }`}>
                {stat.change}
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* Recent Activity */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recent Service Requests */}
        <div className="card">
          <div className="card-header">
            <h3 className="text-lg font-medium text-gray-900">Recent Service Requests</h3>
          </div>
          <div className="card-body">
            {requestStats?.data?.by_type?.slice(0, 5).map((type) => (
              <div key={type.request_type} className="flex justify-between py-2">
                <span className="text-sm text-gray-600">{type.request_type.replace(/_/g, ' ')}</span>
                <span className="text-sm font-medium text-gray-900">
                  {type.open_count} / {type.count}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Deployment Health */}
        <div className="card">
          <div className="card-header">
            <h3 className="text-lg font-medium text-gray-900">Deployment Health</h3>
          </div>
          <div className="card-body">
            <div className="space-y-3">
              <div className="flex justify-between">
                <span className="text-sm text-gray-600">Healthy</span>
                <span className="badge-success">
                  {deploymentStats?.data?.deployments?.healthy_deployments || 0}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-sm text-gray-600">Warning</span>
                <span className="badge-warning">
                  {deploymentStats?.data?.deployments?.warning_deployments || 0}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-sm text-gray-600">Critical</span>
                <span className="badge-error">
                  {deploymentStats?.data?.deployments?.critical_deployments || 0}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-sm text-gray-600">Pending Setup</span>
                <span className="badge-gray">
                  {deploymentStats?.data?.deployments?.pending_deployments || 0}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

export default DashboardPage
