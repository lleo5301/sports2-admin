import Skeleton from './Skeleton'
import SkeletonText from './SkeletonText'

export default function DashboardSkeleton({ animation = 'pulse' }) {
  return (
    <div>
      {/* Header */}
      <Skeleton variant="rectangular" height={32} width="200px" animation={animation} />
      <div className="mt-2">
        <Skeleton variant="text" width="70%" animation={animation} />
      </div>

      {/* Stats Grid */}
      <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="card">
            <div className="card-body">
              {/* Stat name */}
              <Skeleton variant="text" width="60%" animation={animation} />

              {/* Stat value */}
              <div className="mt-2">
                <Skeleton variant="rectangular" height={36} width="80px" animation={animation} />
              </div>

              {/* Stat change */}
              <div className="mt-2">
                <Skeleton variant="text" width="50%" animation={animation} />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Recent Activity Grid */}
      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Recent Service Requests Card */}
        <div className="card">
          <div className="card-header">
            <Skeleton variant="rectangular" height={24} width="200px" animation={animation} />
          </div>
          <div className="card-body">
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, index) => (
                <div key={index} className="flex justify-between py-2">
                  <Skeleton variant="text" width="40%" animation={animation} />
                  <Skeleton variant="text" width="20%" animation={animation} />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Deployment Health Card */}
        <div className="card">
          <div className="card-header">
            <Skeleton variant="rectangular" height={24} width="180px" animation={animation} />
          </div>
          <div className="card-body">
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <div key={index} className="flex justify-between">
                  <Skeleton variant="text" width="35%" animation={animation} />
                  <Skeleton variant="rectangular" height={20} width={40} className="rounded-full" animation={animation} />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
