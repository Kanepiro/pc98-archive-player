// Adapted from MSED (2017 xiaohulugo), see LICENSE.
#include "MSED.h"
#include "CannyChain.h"

#include "local.h"
#include <vector>

using namespace cv;
using namespace std;

#define MIN_FLOAT 0.000101
#define INF 1001001000111

MSED::MSED(void)
{
	idxAll = 1;
}


MSED::~MSED(void)
{
}

void MSED::MSEdge( cv::Mat &image, int gaussSize, double thLow, double cth, std::vector<std::vector<cv::Point> > &edges )
{
	rows = image.rows;
	cols = image.cols;
	rows_1 = rows - 1;
	cols_1 = cols - 1;

	OmapAll = cv::Mat( rows, cols, CV_8UC1, cv::Scalar( 0 ) );
	EmapAll = cv::Mat( rows, cols, 4, cv::Scalar( 0.0 ) );
	cv::GaussianBlur( image, image, cv::Size( gaussSize,gaussSize ), -1 );

	int levels = 4;
	for ( int i=0; i<levels; ++i )
	{
		int scale = int( pow( 2.0, i ) );

		// resize image
		double ratio = 1.0 / scale;
		cv::Size size( cols * ratio, rows * ratio );
		cv::Mat imgResized;
		cv::resize( image, imgResized, size, 0, 0 );

		// edge chain detection
		std::vector<std::vector<cv::Point> > edgeChains;
		CannyChain cannyChainer;
		cannyChainer.run( imgResized, thLow, edgeChains );

		// multi scale suppression for edge area
		cv::Mat msEmap, msOmap;
		MSNonMaximumSuppression( image, imgResized, edgeChains, cth, scale, msEmap, msOmap );
		
		// get overlapped edge map
		getMSEdgeMap( edgeChains, msEmap, msOmap, scale );
	}

	// edge map thinning
	cv::Mat imgMask( rows, cols, CV_8UC1, cv::Scalar( 0 ) );	
	int *ptrE = (int*) EmapAll.data;
	uchar *ptrM = imgMask.data;
	int imgSize = rows * cols;
	for ( int i=0; i<imgSize; ++i )
	{
		if ( *ptrE )
		{
			*ptrM = 255;
		}
		
		ptrE++;   ptrM++;
	}
	thinningGuoHall( imgMask );

	edgeTracking( imgMask, edges );
	edgeConnection( edges );
}

#include "suppress.inc"

void MSED::getMSEdgeMap( std::vector<std::vector<cv::Point> > &edgeChains, cv::Mat &msEmap, cv::Mat &msOmap, int scale )
{
	int rows_n = rows - scale;
	int cols_n = cols - scale;

	if ( scale == 1 )   // keep all the edge chains in level 0
	{
		int *ptrEAll = (int*)EmapAll.data;

		for ( int i=0; i<edgeChains.size(); ++i )
		{
			for ( int j=0; j<edgeChains[i].size(); ++j )
			{
				int loc = edgeChains[i][j].y * cols + edgeChains[i][j].x;
				ptrEAll[loc] = idxAll;
			}

			idxAll++;
		}

		msOmap.copyTo( OmapAll );
	}
	else
	{

		for ( int i=0; i<edgeChains.size(); ++i )
		{
			int idCur = i + 1;

			// get the overlapped index of each point on the edge chain
			std::vector<int> overlappedIdx( edgeChains[i].size(), 0 );

			for ( int j=0; j<edgeChains[i].size(); ++j )
			{
				int x0 = edgeChains[i][j].x * scale;
				int y0 = edgeChains[i][j].y * scale;
				if ( x0 < scale || x0 >= cols_n || y0 < scale || y0 >= rows_n )
				{
					continue;
				}

				int offsetCur = ( y0 - scale ) * cols + x0 - scale;
				int *ptrECur = (int*) msEmap.data + offsetCur;
				int *ptrEAll = (int*) EmapAll.data + offsetCur;
				
				int idLowLevel = 0;
				bool foundTwo = false;
				for ( int y = -scale; y<=scale; ++y )
				{
					for ( int x=-scale; x<=scale; ++x )
					{
						if ( * ptrECur == idCur && *ptrEAll )
						{
							if ( ! idLowLevel )
							{
								idLowLevel = *ptrEAll;
							}
							else if( *ptrEAll != idLowLevel )
							{
								foundTwo = true;
								break;
							}
						}

						ptrECur++;  ptrEAll++;
					}
					if ( foundTwo )
					{
						break;
					}

					ptrECur += cols - 2 * scale - 1;
					ptrEAll += cols - 2 * scale - 1;
				}

				if ( ! idLowLevel || ( idLowLevel && foundTwo ) )
				{
					overlappedIdx[j] = 1;  // cover to the EmapAll
				}
				else
				{
					overlappedIdx[j] = 0;  // suppressed by the low level edges
				}
			}

			// find the covering intervals of the edge chain
			std::vector<int> intervals;

			int length = edgeChains[i].size();
			for ( int m=0; m<length-1; ++m )
			{
				if ( ! overlappedIdx[m] )
				{
					continue;
				}

				int count = 1, n = 0;
				for ( n=m+1; n<length; ++n )
				{
					if ( overlappedIdx[n] )
					{
						count ++;
					}
					else
					{
						break;
					}
				}

				if ( count >= 1 )
				{
					intervals.push_back( max( m - 1, 0 ) );
					intervals.push_back( min( n + 1, length - 1 ) );
					m = n;
				}
			}

			// cover the intervals of the current edge chain onto EmapAll
			for ( int j=0; j<intervals.size()/2; ++j )
			{
				int idxStart = intervals[2*j+0];
				int idxEnd = intervals[2*j+1];
				
				for ( int m=idxStart; m<=idxEnd; ++m )
				{
					int x0 = edgeChains[i][m].x * scale;
					int y0 = edgeChains[i][m].y * scale;
					if ( x0 < scale || x0 >= cols_n || y0 < scale || y0 >= rows_n )
					{
						continue;
					}

					int offsetCur = ( y0 - scale ) * cols + x0 - scale;
					int *ptrECur = (int*) msEmap.data + offsetCur;
					uchar  *ptrOCur = msOmap.data + offsetCur;

					int *ptrEAll = (int*) EmapAll.data + offsetCur;
					uchar  *ptrOAll = OmapAll.data +offsetCur;

					for ( int y = -scale; y<=scale; ++y )
					{
						for ( int x=-scale; x<=scale; ++x )
						{
							if ( * ptrECur == idCur )
							{
								*ptrEAll = idxAll;
								*ptrOAll = *ptrOCur;
							}

							ptrECur++;  ptrOCur++;  
							ptrEAll++;  ptrOAll++;
						}
						ptrECur += cols - 2 * scale - 1;
						ptrOCur += cols - 2 * scale - 1;

						ptrEAll += cols - 2 * scale - 1;
						ptrOAll += cols - 2 * scale - 1;
					}
				}

				idxAll ++;
			}
		}
	}
}

bool MSED::next( cv::Point &pt, uchar **ptrM, int &dir )
{
	if ( pt.x < 1 || pt.x >= cols_1 || pt.y < 1 || pt.y >= rows_1 )
	{
		return false;
	}

	for ( int i=0; i<idxSearch[dir].size(); ++i )
	{
		int dirIdx = idxSearch[dir][i];

		if ( *( *ptrM + offsetTotal[dirIdx] ) )
		{
			for ( int j=0; j<idxSearch[dir].size(); ++j )
			{
				int dirIdxTemp = idxSearch[dir][j];
				if ( *( *ptrM + offsetTotal[dirIdxTemp] ) == 1 )  // find a connect pixel
				{
					return false;
				}
			}

			pt.x += offsetX[dirIdx];
			pt.y += offsetY[dirIdx];
			*ptrM += offsetTotal[dirIdx];

			dir = ( dirIdx + 4 ) % 8;

			return true;
		}
	}
	return false;
}

void MSED::thinningGuoHall( cv::Mat& img )
{
	makeUpImage( img );

	img /= 255;{
 int w=img.cols,h=img.rows;auto a=img.data;
 int delta[]={-w,-w+1,1,w+1,w,w-1,-1,-w-1};
 unsigned char tab[2][256];
 for(int b=0;b<256;b++){
 int p[8];for(int j=0;j<8;j++)p[j]=(b>>j)&1;
 int C=0,U=0,V=0;
 for(int j=0;j<8;j+=2){C+=!p[j]&&(p[j+1]||p[(j+2)%8]);U+=p[(j+7)%8]||p[j];V+=p[j]||p[j+1];}
 int N=min(U,V);
 tab[0][b]=C==1&&N>=2&&N<=3&&!((p[4]||p[5]||!p[7])&&p[6]);
 tab[1][b]=C==1&&N>=2&&N<=3&&!((p[0]||p[1]||!p[3])&&p[2]);
 }
 vector<int> q[2],rem;vector<unsigned char> bits(w*h,0);
 for(int y=1;y<h-1;y++)for(int j=y*w+1;j<(y+1)*w-1;j++)if(a[j]){bits[j]=3;q[0].push_back(j);q[1].push_back(j);}
 while(q[0].size()||q[1].size())for(int t=0;t<2;t++){
 rem.clear();
 for(int j:q[t]){bits[j]&=~(1<<t);if(!a[j])continue;
 int b=0;for(int k=0;k<8;k++)b|=a[j+delta[k]]<<k;if(tab[t][b])rem.push_back(j);}
 q[t].clear();
 for(int j:rem)a[j]=0;
 for(int j:rem)for(int d:delta){int k=j+d;if(!a[k]||bits[k]==3||k<w||k>=w*(h-1)||k%w==0||k%w==w-1)continue;
 if(!(bits[k]&1))q[0].push_back(k);if(!(bits[k]&2))q[1].push_back(k);bits[k]=3;}
 }
 img*=255;return;
}
	}

void MSED::makeUpImage( cv::Mat& img )
{
	int xTemp[8] = { -1,  0,  1, 1, 1, 0, -1, -1 };
	offsetX = std::vector<int>( xTemp, xTemp + 8 );

	int yTemp[8] = { -1, -1, -1, 0, 1, 1,  1,  0 };
	offsetY = std::vector<int>( yTemp, yTemp + 8 );

	offsetTotal.resize( 8 );
	for ( int i=0; i<8; ++i )
	{
		offsetTotal[i] = offsetY[i] * cols + offsetX[i];
	}

	for ( int y=1; y<rows_1; ++y )
	{
		for ( int x=1; x<cols_1; ++x )
		{
			uchar *ptr = img.data + y * cols + x;

			if ( ! *ptr )
			{
				int count = 0;
				for ( int m=0; m<8; ++m )
				{
					if ( *( ptr + offsetTotal[m] ) )
					{
						count ++;
					}
				}

				if ( count >= 5 )
				{
					*ptr = 255;
				}
			}
		}
	}
}


void MSED::edgeTracking( cv::Mat &edgeMap, std::vector<std::vector<cv::Point> > &edgeChains )
{
	int xTemp[8] = { -1,  0,  1, 1, 1, 0, -1, -1 };
	offsetX = std::vector<int>( xTemp, xTemp + 8 );

	int yTemp[8] = { -1, -1, -1, 0, 1, 1,  1,  0 };
	offsetY = std::vector<int>( yTemp, yTemp + 8 );

	offsetTotal.resize( 8 );
	for ( int i=0; i<8; ++i )
	{
		offsetTotal[i] = offsetY[i] * cols + offsetX[i];
	}

	idxSearch = std::vector<std::vector<int> >( 8, std::vector<int>(5) );
	for ( int i=0; i<8; ++i )
	{
		idxSearch[i][0] = ( i + 4 ) % 8;
		idxSearch[i][1] = ( i + 3 ) % 8;
		idxSearch[i][2] = ( i + 5 ) % 8;
		idxSearch[i][3] = ( i + 2 ) % 8;
		idxSearch[i][4] = ( i + 6 ) % 8;
	}

	//
	edgeMap.copyTo( mask );

	for ( int y=0; y<rows; ++y )
	{
		for ( int x=0; x<cols; ++x )
		{
			int loc = y * cols + x;
			if ( ! mask.data[loc] )
			{
				continue;
			}

			int dir1 = 0, dir2 = 0;
			if ( OmapAll.data[loc] == 0 )   // vertical edge
			{
				dir1 = 1;
				dir2 = 5;
			}
			else
			{
				dir1 = 3;
				dir2 = 7;
			}

			std::vector<cv::Point> chain;

			cv::Point pt( x, y );
			uchar* ptrM = mask.data + loc;
			do
			{
				chain.push_back( pt );
				*ptrM = 0;
			} while ( next( pt, &ptrM, dir1 ) );

			cv::Point temp;
			for ( int m = 0, n = chain.size() - 1; m<n; ++m, --n )
			{
				temp = chain[m];
				chain[m] = chain[n];
				chain[n] = temp;
			}

			// Find and add feature pixels to the begin of the string.
			pt.x = x;
			pt.y = y;
			ptrM = mask.data + loc;
			if ( next( pt, &ptrM, dir2 ) )
			{
				do
				{
					chain.push_back( pt );
					*ptrM = 0;
				} while ( next( pt, &ptrM, dir2 ) );
			}

			if ( chain.size() >= 10 )
			{
				edgeChains.push_back( chain );
			}
		}
	}
}

void MSED::edgeConnection( std::vector<std::vector<cv::Point> > &edgeChains )
{
	cv::Mat maskTemp( rows, cols, 4, cv::Scalar( -1 ) );
	int * ptrM = (int*) maskTemp.data;

	for ( int i=0; i<edgeChains.size(); ++i )
	{
		for ( int j=0; j<edgeChains[i].size(); ++j )
		{
			int loc = edgeChains[i][j].y * cols + edgeChains[i][j].x;
			ptrM[loc] = i;
		}
	}

	int step = 10;
	std::vector<int> mergedIdx( edgeChains.size(), 0 );
	for ( int i=0; i<edgeChains.size(); ++i )
	{
		if ( mergedIdx[i] )
		{
			continue;
		}

		if ( i == 8 )
		{
			int aa = 0;
		}

		bool merged = false;
		int idxChain = 0, idxPixelStart = 0, idxPixelEnd = 0;

		if ( i == 8 )
		{
			int aa = 0;
		}
		// from the begin
		int t1 = min( step, (int)edgeChains[i].size() );	
		int j = 0;
		for ( j=0; j<t1; ++j )
		{
			int x = edgeChains[i][j].x;
			int y = edgeChains[i][j].y;
			if ( x < 1 || x >= cols_1 || y < 1 || y >= rows_1 )
			{
				continue;
			}

			int *ptrTemp = (int*) maskTemp.data + y * cols + x;
			for ( int m=0; m<8; ++m )
			{
				int idxSearched = *( ptrTemp + offsetTotal[m] );

				if ( idxSearched >= 0 && idxSearched != i )
				{
					if ( mergedIdx[idxSearched] )
					{
						continue;
					}

					int n = 0;
					int xSearched = x + offsetX[m];
					int ySearched = y + offsetY[m];
					for ( n=0; n<edgeChains[idxSearched].size(); ++n )
					{
						if ( edgeChains[idxSearched][n].x == xSearched && edgeChains[idxSearched][n].y == ySearched )
						{
							break;
						}
					}

					if ( n < step || n > edgeChains[idxSearched].size() - step )  // merge these two edge chain
					{
						merged = true;
						idxChain = idxSearched;
						if ( n < step )
						{
							idxPixelStart = n;
							idxPixelEnd = edgeChains[idxSearched].size();
						}
						else
						{
							idxPixelStart = n;
							idxPixelEnd = 0;
						}
						break;
					}
				}
			}

			if ( merged )
			{
				break;
			}
		}

		if ( merged )
		{
			std::vector<cv::Point> mergedChain;
			for ( int m=edgeChains[i].size()-1; m>=j; --m )
			{
				mergedChain.push_back( edgeChains[i][m] );
			}

			int order = 1;
			if ( idxPixelEnd < idxPixelStart )
			{
				order = -1;
			}

			for ( int m=idxPixelStart; m!=idxPixelEnd; m+= order )
			{
				mergedChain.push_back( edgeChains[idxChain][m] );				
			}
			edgeChains.push_back( mergedChain );

			for ( int m=0; m<j; ++m )
			{
				int loc = edgeChains[i][m].y * cols + edgeChains[i][m].x;
				ptrM[loc] = -1;
			}

			for ( int m=idxPixelStart; m!=idxPixelEnd; m+= order )
			{
				int loc = edgeChains[idxChain][m].y * cols + edgeChains[idxChain][m].x;
				ptrM[loc] = -1;
			}

			int idxTemp = edgeChains.size() - 1;
			for ( int m=0; m<mergedChain.size(); ++m )
			{
				int loc = mergedChain[m].y * cols + mergedChain[m].x;
				ptrM[loc] = idxTemp;
			}

			mergedIdx[i] = 1;
			mergedIdx[idxChain] = 1;
			mergedIdx.push_back( 0 );
			continue;
		}

		// from the end
		int t2 = max( 0, (int)edgeChains[i].size() - 1 - step );
		for ( j=edgeChains[i].size() - 1; j>t2; --j )
		{
			int x = edgeChains[i][j].x;
			int y = edgeChains[i][j].y;
			if ( x < 1 || x >= cols_1 || y < 1 || y >= rows_1 )
			{
				continue;
			}


			int *ptrTemp = (int*) maskTemp.data + y * cols + x;
			for ( int m=0; m<8; ++m )
			{
				int idxSearched = *( ptrTemp + offsetTotal[m] );

				if ( idxSearched >= 0  && idxSearched != i )
				{
					if ( mergedIdx[idxSearched] )
					{
						continue;
					}

					int n = 0;
					int xSearched = x + offsetX[m];
					int ySearched = y + offsetY[m];
					for ( n=0; n<edgeChains[idxSearched].size(); ++n )
					{
						if ( edgeChains[idxSearched][n].x == xSearched && edgeChains[idxSearched][n].y == ySearched )
						{
							break;
						}
					}

					if ( n < step || n > edgeChains[idxSearched].size() - step )  // merge these two edge chain
					{
						merged = true;
						idxChain = idxSearched;
						if ( n < step )
						{
							idxPixelStart = n;
							idxPixelEnd = edgeChains[idxSearched].size();
						}
						else
						{
							idxPixelStart = n;
							idxPixelEnd = 0;
						}
						break;
					}
				}
			}

			if ( merged )
			{
				break;
			}
		}

		if ( merged )
		{
			std::vector<cv::Point> mergedChain( edgeChains[i].begin(), edgeChains[i].begin() + j );

			int order = 1;
			if ( idxPixelEnd < idxPixelStart )
			{
				order = -1;
			}

			for ( int m=idxPixelStart; m!=idxPixelEnd; m+= order )
			{
				mergedChain.push_back( edgeChains[idxChain][m] );				
			}
			edgeChains.push_back( mergedChain );

			for ( int m=j; m<edgeChains[i].size(); ++m )
			{
				int loc = edgeChains[i][m].y * cols + edgeChains[i][m].x;
				ptrM[loc] = -1;
			}

			for ( int m=idxPixelStart; m!=idxPixelEnd; m+=order )
			{
				int loc = edgeChains[idxChain][m].y * cols + edgeChains[idxChain][m].x;
				ptrM[loc] = -1;
			}

			int idxTemp = edgeChains.size() - 1;
			for ( int m=0; m<mergedChain.size(); ++m )
			{
				int loc = mergedChain[m].y * cols + mergedChain[m].x;
				ptrM[loc] = idxTemp;
			}

			mergedIdx[i] = 1;
			mergedIdx[idxChain] = 1;
			mergedIdx.push_back( 0 );
			continue;
		}
	}

	std::vector<std::vector<cv::Point> > edgeChainsNew;
	for ( int i=0; i<mergedIdx.size(); ++i )
	{
		if ( !mergedIdx[i] )
		{
			edgeChainsNew.push_back( edgeChains[i] );
		}
	}
	edgeChains = edgeChainsNew;
}
